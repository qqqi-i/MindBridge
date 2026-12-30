"""Reproducible source-level retrieval comparison. Fit only on the local corpus."""
from collections import Counter
from math import log,log2,ceil
from statistics import mean
from time import perf_counter
import json
from pathlib import Path
from app.services.knowledge import KnowledgeService,SearchResult,tokenize
from app.models.entities import KnowledgeChunk

K=4
MODES=("bm25","vector","fusion","rerank","bm25_rank")

# Separate supplemental multi-source cases. The original 60 all name one source each.
EXTRA=[
 ("备考熬夜导致作息混乱，怎么安排考试周的睡眠？","exam-season-guidance","sleep-routine-self-care"),
 ("新生想家，与室友沟通也不顺利。","adjustment-and-transition","relationships-and-family"),
 ("我担心去心理中心留下隐私信息，预约前可以问什么？","privacy-boundaries-and-ethics","counselor-referral-and-resources"),
 ("学业倦怠和长期心情低落时如何恢复节奏？","academic-stress-and-burnout","low-mood-depression-support"),
 ("考前焦虑发作时怎样做 grounding 练习？","exam-season-guidance","anxiety-panic-grounding"),
 ("同学有紧急危险，应该怎样联系校内支持资源？","risk-policy","counselor-referral-and-resources"),
 ("因家庭冲突情绪低落，怎样与父母沟通？","relationships-and-family","low-mood-depression-support"),
 ("临近期末学习任务超负荷，怎么分解复习安排？","academic-stress-and-burnout","exam-season-guidance"),
 ("睡前反复担忧，如何放松并稳定睡眠节奏？","anxiety-panic-grounding","sleep-routine-self-care"),
 ("刚入学不适应，想了解心理咨询预约流程。","adjustment-and-transition","counselor-referral-and-resources"),
 ("危机求助时，保密边界和安全优先如何权衡？","privacy-boundaries-and-ethics","risk-policy"),
 ("校园心理支持中出现恐慌时可以使用哪些稳定技巧？","campus-mental-health","anxiety-panic-grounding"),
]

def score(sources,expected,k=K):
    gold=set(expected)
    if not gold or k<1:
        raise ValueError("标注和 K 不能为空")
    seen=set()
    ranks=[]
    for pos,src in enumerate(sources[:k],1):
        if src in gold and src not in seen:
            ranks.append(pos)
            seen.add(src)
    dcg=sum(1/log2(p+1) for p in ranks)
    ideal=sum(1/log2(p+1) for p in range(1,min(k,len(gold))+1))
    return dict(hit=float(bool(ranks)),recall=len(ranks)/len(gold),mrr=1/ranks[0] if ranks else 0.,
                ndcg=dcg/ideal,precision=len(ranks)/k)

class LocalLSA:
    """Log TF-IDF, then truncated SVD into a shared latent space. No remote embeddings."""
    def __init__(self,chunks):
        import numpy as np
        self.np=np
        self.docs=chunks
        tokens=[Counter(tokenize(c.content)) for c in chunks]
        df=Counter(t for row in tokens for t in row)
        self.vocab={t:i for i,t in enumerate(sorted(df))}
        self.idf={t:1+log((len(tokens)+1)/(n+1)) for t,n in df.items()}
        x=np.stack([self._vector(row) for row in tokens])
        # Eigenvectors of X X^T yield left singular vectors of X.
        vals,u=np.linalg.eigh(x @ x.T)
        self.dim=min(24,max(1,len(chunks)*2//3),int((vals>1e-10).sum()))
        if self.dim==0:
            raise ValueError("空语料")
        self.basis=(u[:,-self.dim:].T @ x)/np.sqrt(vals[-self.dim:,None])
        self.docs_proj=x @ self.basis.T
        self.docs_proj/=np.maximum(np.linalg.norm(self.docs_proj,axis=1,keepdims=True),1e-10)

    def _vector(self,counts):
        v=self.np.zeros(len(self.vocab))
        for t,freq in counts.items():
            if t in self.vocab:
                v[self.vocab[t]]=(1+log(freq))*self.idf[t]
        return v/max(float(self.np.linalg.norm(v)),1e-10)

    def search(self,q,n):
        z=self.basis @ self._vector(Counter(tokenize(q)))
        sim=self.docs_proj @ (z/max(float(self.np.linalg.norm(z)),1e-10))
        return [SearchResult(c.id,c.source,c.content,float(s))
                for c,s in sorted(zip(self.docs,sim),key=lambda p:-p[1]) if s>0][:n]

def evaluate(service,original):
    chunks=service.db.query(KnowledgeChunk).order_by(KnowledgeChunk.id).all()
    vector=LocalLSA(chunks)
    methods={name:KnowledgeService(service.db,service.settings.model_copy(update={
        "knowledge_rerank_enabled":name in ("rerank","bm25_rank")
    })) for name in MODES}
    def lookup(mode,q):
        engine=methods[mode]
        n=engine._candidate_k(K)
        v=vector.search(q,n) if mode in ("vector","fusion","rerank") else []
        b=engine._retrieve_bm25(q,n,chunks) if mode!="vector" else []
        return engine._fuse_and_rerank(q,v,b,K)

    extra=[{"id":"extra-%02d"%i,"question":q,"expectedSources":[a+".md",b+".md"]}
           for i,(q,a,b) in enumerate(EXTRA,1)]
    known={c.source for c in chunks}
    for mode in MODES:
        lookup(mode,"校园生活")
    def run(cases):
        rows={m:[] for m in MODES}
        for i,case in enumerate(cases):
            gold=case["expectedSources"]
            if not set(gold)<=known:
                raise ValueError("缺失评测来源")
            for m in MODES[i%len(MODES):]+MODES[:i%len(MODES)]:
                t=perf_counter()
                result=lookup(m,case["question"])
                ms=1000*(perf_counter()-t)
                found=[r.source for r in result]
                rows[m].append(dict(id=case["id"],ms=ms,expected=gold,found=found,**score(found,gold)))
        summaries=[]
        for m,values in rows.items():
            stats={name:round(mean(v[name] for v in values),6) for name in ("hit","recall","mrr","ndcg","ms","precision")}
            stats["p95"]=round(sorted(v["ms"] for v in values)[ceil(.95*len(values))-1],4)
            misses=[v['id'] for v in values if v['recall']<1]
            summaries.append(dict(mode=m,**stats,misses=misses))
        return {"total":len(cases),"methods":summaries,"details":rows}
    return {"k":K,"chunks":len(chunks),"documents":len(known),"dimensions":vector.dim,
            "original":run(original),"extra":run(extra)}
