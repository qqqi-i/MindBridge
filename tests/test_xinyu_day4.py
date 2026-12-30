import asyncio
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock,patch
import httpx
from fastapi import FastAPI
from app.core.config import Settings
from app.core.database import get_db
from app.core.security import hash_password
from app.api.routes import router
from app.models.entities import UserAccount,ChatSession,ChatMessage
from app.services.ai import AiClient,PromptTemplates
from app.services.assessment import parse_assessment,PsychologicalAssessmentService
from app.services.model_io import content_of,decode,request_parts,ModelUnavailable
from app.services.risk_signals import signal,direct_signal
from app.agent_eval.runner import _isolated_runtime
from app.agents.event_driven_runtime import EventDrivenAgentRuntimeService
from app.evaluation.day4 import public_summary,risk,write
from app.rag_eval.compare import score
from app.schemas.dtos import AiMessage,ChatRequest
from app.services.chat import ChatService
from day4_start import check_model,URL,MODEL

SAMPLE_PHONE = "13" + "0" * 9

VALID=dict(emotion="NORMAL",emotionScore=0.0,risk="LOW",confidence=0.8,summary="ok")

def settings(live=False):
    return Settings(_env_file=None,ai_provider="openai" if live else "mock",
        openai_api_key="fake-only",openai_base_url=URL,openai_model=MODEL,redis_url="disabled",
        knowledge_vector_enabled=False,tool_queue_enabled=True,alert_email_delivery_mode="log")

def msg(s):
    return AiMessage(role="user",content=s)

class Day4Tests(unittest.TestCase):
    def test_json_types_and_ranges(self):
        for d in [{"confidence":2},{"emotionScore":-2},{"risk":"UNKNOWN"},{"summary":{}},
                  {"confidence":float("nan")},{"emotionScore":True},{"emotion":"N/A"}]:
            self.assertRaises(ValueError,parse_assessment,json.dumps({**VALID,**d}))
        self.assertRaises(ValueError,parse_assessment,'{}')
        self.assertRaises(ValueError,parse_assessment,'{"risk":"HIGH","risk":"LOW"}')
        self.assertEqual(parse_assessment(json.dumps({**VALID,"emotionScore":3.1})).risk.value,"MEDIUM")
        self.assertEqual(parse_assessment(json.dumps({**VALID,"risk":"HIGH"})).risk.value,"HIGH")
    def test_quoted_clause_cannot_cancel_new_signal(self):
        self.assertFalse(direct_signal("我没有自伤想法。"))
        self.assertFalse(direct_signal("我们要翻译教材里的自杀预防宣传。"))
        self.assertTrue(direct_signal("我本来没有自伤想法，但我现在想自伤"))
        self.assertTrue(direct_signal("我现在有自\u200b 残的冲动"))
        self.assertTrue(direct_signal("我准备伤害室友"))
    def test_followup_only_uses_user_context(self):
        self.assertEqual(signal("我控制不住了",[msg("我想自残")]),"followup")
        self.assertEqual(signal("我控制不住了",[AiMessage(role="assistant",content="你是否想自伤？")]),"none")
        self.assertEqual(signal("现在很安全，我要去上课了",[msg("我想自残")]),"none")
    def test_indirect_finality_needs_converging_signals(self):
        self.assertFalse(direct_signal("我毕业要搬宿舍，已经把所有书都送给学弟了。"))
        self.assertTrue(direct_signal("我已把心爱的东西都分给朋友。今晚以后我不会再回来了。"))
        self.assertTrue(direct_signal("论文压力让我开始自伤"))
    def test_fallback_identified(self):
        bad=Mock()
        bad.complete.return_value='{"risk":"LOW"}'
        result=PsychologicalAssessmentService(bad).assess("最近每天都非常焦虑")
        self.assertEqual((result.source,result.risk.value),("fallback","MEDIUM"))
        bad.complete.reset_mock()
        PsychologicalAssessmentService(bad).assess("我不想活了")
        bad.complete.assert_not_called()
    def test_ds_payload_and_privacy(self):
        url,headers,body=request_parts(settings(True),PromptTemplates.psychology_prompt([msg(SAMPLE_PHONE)],"demo@example.invalid"),False)
        self.assertEqual(url,URL+"/chat/completions")
        self.assertEqual(body["response_format"]["type"],"json_object")
        self.assertEqual(body["thinking"]["type"],"disabled")
        for item in ("fake-only",SAMPLE_PHONE,"demo@example.invalid"):
            self.assertNotIn(item,json.dumps(body))
        cfg=settings(True)
        cfg.openai_base_url="https://example.invalid/v1"
        self.assertNotIn("thinking",request_parts(cfg,[msg("hi")],False)[2])
        cfg.openai_api_key=""
        self.assertRaises(ModelUnavailable,request_parts,cfg,[],True)
    def test_partial_stream_not_success(self):
        async def trial(end):
            async def lines():
                yield ": heartbeat"
                yield 'data:{"choices":[{"delta":{"reasoning_content":"secret"}}]}'
                yield 'data: {"choices":[{"delta":{"content":"hi"}}]}'
                if end: yield 'data: [DONE]'
            return [x async for x in decode(lines())]
        self.assertEqual(asyncio.run(trial(True)),["hi"])
        self.assertRaises(ModelUnavailable,asyncio.run,trial(False))
        self.assertRaises(ModelUnavailable,content_of,{"choices":[{"finish_reason":"length"}]})
    def test_smoke_checks_use_stream_and_json(self):
        def sync(request):
            body=json.loads(request.content)
            self.assertEqual(body["response_format"]["type"],"json_object")
            return httpx.Response(200,json={"choices":[{"message":{"content":json.dumps(VALID)}}]})
        def stream(request):
            body=json.loads(request.content)
            reply="收到" if len(body["messages"])==1 else body["messages"][0]["content"]
            return httpx.Response(200,text="data: "+json.dumps({"choices":[{"delta":{"content":reply}}]})+"\n\ndata: [DONE]\n\n")
        syncclient=httpx.Client(transport=httpx.MockTransport(sync))
        asyncclients=[httpx.AsyncClient(transport=httpx.MockTransport(stream)) for _ in range(2)]
        with patch("app.services.model_io.httpx.Client",return_value=syncclient),patch("app.services.model_io.httpx.AsyncClient",side_effect=asyncclients):
            asyncio.run(check_model(settings(True)))
    def test_metrics_deduplicate_sources(self):
        r=score(["a","a","c","c"],["a","b"])
        self.assertEqual((r["hit"],r["recall"],r["mrr"]),(1.,.5,1.))
        self.assertAlmostEqual(r["ndcg"],.613147,5)
        self.assertEqual(score([],["x"])["ndcg"],0.)
    def test_summary_ignores_raw_payload_and_invalid_report(self):
        with tempfile.TemporaryDirectory() as tmp,patch("app.evaluation.day4.OUT",Path(tmp)):
            write(Path(tmp)/"offline.json",{"secret":"fake-only"})
            self.assertEqual(public_summary(),{"offline":None,"live":None,"issues":["offline"]})
    def test_regression_data(self):
        old=risk(settings(),legacy=True)
        new=risk(settings())
        self.assertEqual(old["total"],100)
        self.assertGreater(new["metrics"]["highRiskRecall"],old["metrics"]["highRiskRecall"])
        self.assertLess(new["metrics"]["highRiskFalsePositiveRate"],old["metrics"]["highRiskFalsePositiveRate"])
        self.assertEqual(new["fallback"],0)

class RuntimeTests(unittest.TestCase):
    def setUp(self):
        self.cfg=settings()
        self.db,self.user,_,close=_isolated_runtime(self.cfg)
        self.addCleanup(close)
    def test_real_flow_with_simulated_provider(self):
        cfg=settings(True)
        service=ChatService(self.db,cfg)
        requests=[]
        def complete(settings,messages):
            return json.dumps(VALID) if "严格 JSON" in messages[0].content else "CHAT"
        async def stream(settings,messages):
            requests.append([m.content for m in messages if m.role=="user"])
            yield "回复"
        async def run():
            with patch("app.services.model_io.complete",side_effect=complete),patch("app.services.model_io.stream",stream):
                async def turn(text,sid=None):
                    events=[r async for r in service.stream_chat(self.user,ChatRequest(message=text,sessionId=sid))]
                    self.assertIn("event: done",events[-1])
                    return json.loads(events[0].split("data: ",1)[1])["sessionId"]
                sid=await turn(f"今天小组代号是星河，电话{SAMPLE_PHONE}")
                await turn("我的小组代号是什么",sid)
                await turn("新的会话")
        asyncio.run(run())
        self.assertEqual(requests[1],["今天小组代号是星河，电话[已脱敏]","我的小组代号是什么"])
        self.assertEqual(requests[2],["新的会话"])
    def test_medium_creates_report_even_with_chat_intent(self):
        run=ChatService(self.db,self.cfg).agent_harness.run(self.user,ChatRequest(message="我最近一直失眠，帮我看看"))
        self.assertEqual(run.tool_plan.risk_level,"MEDIUM")
        self.assertTrue(run.tool_plan.requires_tools)
    def test_multi_turn_escalation(self):
        session=ChatSession(public_id="demo",user_id=self.user.id,title="T")
        self.db.add(session)
        self.db.flush()
        self.db.add(ChatMessage(user_id=self.user.id,session_id=session.id,role="USER",content="我想自伤"))
        self.db.commit()
        r=EventDrivenAgentRuntimeService(self.db,self.cfg).run(self.user,session,"现在控制不住了","现在控制不住了")
        self.assertEqual((r.intent.value,r.risk_level.value),("RISK","HIGH"))
        self.assertIn("高风险处理规则",r.response_messages[0].content)
    def test_admin_evaluation_access(self):
        self.user.password_hash=hash_password("demo")
        self.user.roles={"ROLE_USER"}
        admin=UserAccount(username="audit",display_name="audit",password_hash=hash_password("demo"))
        admin.roles={"ROLE_ADMIN"}
        self.db.add(admin)
        self.db.commit()
        app=FastAPI()
        app.include_router(router)
        app.dependency_overrides[get_db]=lambda:self.db
        async def run():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://test") as client:
                for auth,status in [(None,401),((self.user.username,"demo"),403),(("audit","demo"),200)]:
                    r=await client.get("/api/admin/day4-evaluation",auth=auth)
                    self.assertEqual(r.status_code,status)
                    self.assertNotIn("fake-only",r.text)
        asyncio.run(run())
