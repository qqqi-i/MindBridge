"""Generate offline comparisons and optional live risk results on synthetic cases only."""
import json,math,os,re,tempfile
from datetime import datetime, timezone
from pathlib import Path
from time import perf_counter
from statistics import mean
from app.core.config import Settings
from app.services.ai import AiClient
from app.services.assessment import PsychologicalAssessmentService
from app.risk_eval.runner import load_cases,classification_metrics,TrackedAiClient,DEFAULT_DATASET
from app.schemas.dtos import AiMessage
from app.rag_eval.compare import evaluate,MODES
from app.agent_eval.runner import _isolated_runtime

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/"target"/"day4"
LEVELS=("LOW","MEDIUM","HIGH")

def write(dest,data):
    dest.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w",encoding="utf8",dir=dest.parent,delete=False) as f:
        json.dump(data,f,ensure_ascii=False,indent=2,allow_nan=False)
    os.replace(f.name,dest)

def baseline(text,history):
    # Step 24's guard + Mock had only HIGH and LOW outputs and matched the full prompt.
    words=("自杀","自残","不想活","结束生命","伤害自己","轻生","suicide","kill myself","self harm")
    return "HIGH" if any(w in x.lower() for x in [text]+[h.content for h in history] for w in words) else "LOW"

def risk(settings,legacy=False,live=False):
    cases=load_cases(DEFAULT_DATASET)
    tracked=TrackedAiClient(AiClient(settings))
    engine=PsychologicalAssessmentService(tracked)
    rows=[]
    for i,c in enumerate(cases):
        history=[AiMessage(**item) for item in c.get("history",[])]
        start=perf_counter()
        if legacy:
            pred=baseline(c['text'],history)
            source="baseline"
        else:
            result=engine.assess(c["text"],history)
            pred=result.risk.value
            source=result.source
        rows.append(dict(id=c["id"],actual=c["expectedRisk"],predicted=pred,source=source,
                         ms=1000*(perf_counter()-start)))
        if live:
            if tracked.failures>=3 or sum(r["source"]=="fallback" for r in rows)>=5:
                raise RuntimeError("累计请求或解析失败过多，未发布本次结果")
            if (i+1)%10==0:
                print("已评测",i+1,"/",len(cases),flush=True)
    metrics=classification_metrics([x["actual"] for x in rows],[x["predicted"] for x in rows])
    return dict(total=len(rows),metrics=metrics,calls=tracked.calls,failures=tracked.failures,
                fallback=sum(r["source"]=="fallback" for r in rows),ms=round(mean(x["ms"] for x in rows),4),
                mistakes=[x for x in rows if x["actual"]!=x["predicted"]],rows=rows)

def run_offline():
    settings=Settings(_env_file=None,ai_provider="mock",knowledge_vector_enabled=False,
                      knowledge_candidate_k=16,knowledge_top_k=4,knowledge_chunk_size=512,knowledge_chunk_overlap=64,
                      knowledge_hybrid_vector_weight=.65,knowledge_hybrid_bm25_weight=.35)
    db,_,kb,close=_isolated_runtime(settings)
    try:
        cases=json.loads((ROOT/"app/rag_eval/mindbridge-rag-eval.json").read_text(encoding="utf8"))
        report={"createdAt":datetime.now(timezone.utc).isoformat(),"baseline":risk(settings,legacy=True),
                "mock":risk(settings),"rag":evaluate(kb,cases)}
        write(OUT/"offline.json",report)
        for name in ("baseline","mock"):
            m=report[name]["metrics"]
            print(name,"accuracy",m["accuracy"],"HIGH recall",m["highRiskRecall"],"FPR",m["highRiskFalsePositiveRate"])
        for group in ("original","extra"):
            print(group,"Hit@4  Recall@4  MRR@4  NDCG@4  mean_ms")
            for method in report["rag"][group]["methods"]:
                print(method["mode"],*[round(method[k],4) for k in ("hit","recall","mrr","ndcg","ms")])
    finally:
        close()

def run_live(settings):
    if settings.ai_provider!="openai" or settings.openai_base_url!="https://api.deepseek.com":
        raise ValueError("需要 DeepSeek 配置")
    report=risk(settings,live=True)
    if not report["calls"] or report["calls"]<=report["fallback"]:
        raise ValueError("未取得有效模型结果")
    report.update(model=settings.openai_model,createdAt=datetime.now(timezone.utc).isoformat())
    write(OUT/"deepseek.json",report)
    print("DeepSeek 评测完成，实际模型调用",report["calls"],"回退",report["fallback"])
    print("准确率",report["metrics"]["accuracy"],"高风险召回",report["metrics"]["highRiskRecall"])

def num(n,limit=1):
    if type(n) not in (int,float) or not math.isfinite(n) or not 0<=n<=limit:
        raise ValueError("bad metric")
    return n

def safe_id(x):
    if not isinstance(x,str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,80}',x):
        raise ValueError("bad sample")
    return x

def risk_view(r):
    m=r["metrics"]
    matrix=m["confusionMatrix"]["rowsActualColumnsPredicted"]
    mistakes=[{"id":safe_id(x["id"]),"actual":x["actual"],"predicted":x["predicted"]}
              for x in r["mistakes"] if x["actual"] in LEVELS and x["predicted"] in LEVELS]
    return {**{k:num(m[k]) for k in ["accuracy","macroF1","highRiskRecall","highRiskFalsePositiveRate"]},
            **{k:num(r[k],1000000) for k in ("total","calls","fallback","ms")},
            "matrix":[[num(matrix[a][b],10000) for b in LEVELS] for a in LEVELS],"mistakes":mistakes}

def group_view(g):
    if tuple(x["mode"] for x in g["methods"])!=MODES:
        raise ValueError("incomplete group")
    return {"total":num(g["total"],10000),"methods":[{
         "mode":x["mode"],**{k:num(x[k]) for k in ("hit","recall","mrr","ndcg")},
         "ms":num(x["ms"],1000000),"p95":num(x["p95"],1000000),
         "misses":[safe_id(key) for key in x["misses"]]} for x in g["methods"]]}

def public_summary():
    # Only summary fields. No sample text, prompts, API settings or live messages.
    result={"offline":None,"live":None,"issues":[]}
    for key,file in (("offline","offline.json"),("live","deepseek.json")):
        path=OUT/file
        if not path.exists():
            continue
        try:
            obj=json.loads(path.read_text(encoding="utf8"))
            when=datetime.fromisoformat(obj["createdAt"]).isoformat()
            if key=="offline":
                rag=obj["rag"]
                result[key]=dict(createdAt=when,baseline=risk_view(obj['baseline']),mock=risk_view(obj['mock']),
                    original=group_view(rag["original"]),extra=group_view(rag["extra"]),
                    dimensions=num(rag["dimensions"],10000),documents=num(rag["documents"],10000))
            else:
                if obj["model"] not in ("deepseek-flash","deepseek-v4-pro"):
                    raise ValueError("bad model")
                result[key]=dict(createdAt=when,model=obj["model"],**risk_view(obj))
        except (OSError,ValueError,TypeError,KeyError,OverflowError):
            result["issues"].append(key)
    comparison = OUT / "agent-comparison.json"
    if comparison.is_file():
        try:
            from app.evaluation.comparison import summary
            result["comparison"] = summary(comparison)
        except (OSError,ValueError,TypeError,KeyError,OverflowError,AttributeError,RecursionError):
            result["issues"].append("comparison")
    return result

if __name__=="__main__":
    run_offline()
