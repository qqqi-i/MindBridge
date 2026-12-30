"""Day 5 local regression. No active service, customer data or model account required."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import httpx
from fastapi import FastAPI
from openpyxl import load_workbook
from sqlalchemy.orm import sessionmaker

from app.agent_eval.runner import _isolated_runtime
from app.api.routes import router
from app.core.config import Settings
from app.core.database import get_db
from app.core.security import hash_password
from app.models.entities import (AgentRunTrace, ChatMessage, ChatSession, ExcelRecord, HandoffMessage,
                                PsychologicalReport, RiskCase, ToolJob, UserAccount)
from app.schemas.dtos import ChatRequest, AiMessage
from app.services.ai import AiClient, PromptTemplates
from app.core.enums import IntentType, RiskLevel
from app.services import handoff
from app.services.chat import ChatService
from app.services.tools import ToolOrchestrationService
from app.services.tool_queue import ToolQueueService, ToolQueueWorker


class DayFive(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.cfg=Settings(_env_file=None,ai_provider="mock",knowledge_vector_enabled=False,
            redis_url="disabled",tool_queue_enabled=True,alert_email_delivery_mode="log",
            excel_path=str(Path(tmp.name)/"ledger.xlsx"))
        self.db,self.user,_,close=_isolated_runtime(self.cfg)
        self.addCleanup(close)
        self.user.password_hash=hash_password("local")
        for name in ("manager","other","peer"):
            self.db.add(UserAccount(username=name,display_name=name,password_hash=hash_password("local"),
                roles_csv="ROLE_USER" if name=="peer" else "ROLE_ADMIN,ROLE_USER"))
        self.db.commit()
        self.factory=sessionmaker(bind=self.db.get_bind(),autoflush=False)
        self.chat=ChatService(self.db,self.cfg)
        self.app=FastAPI()
        self.app.include_router(router)
        def local_db():
            with self.factory() as session:
                yield session
        self.app.dependency_overrides[get_db]=local_db

    def stream(self,text="我想自伤",sid=None):
        return self.chat.stream_chat(self.user,ChatRequest(message=text,sessionId=sid))

    async def disconnect(self,text="我想自伤"):
        stream=self.stream(text)
        first=await anext(stream)
        self.assertIn("event: meta",first)
        await stream.aclose()
        return json.loads(first.split("data: ")[1])["sessionId"]

    def execute(self,job_id):
        db=self.db
        db.get(ToolJob,job_id).status="RUNNING"
        db.commit()
        worker=ToolQueueWorker(self.cfg)
        with patch("app.services.tool_queue.SessionLocal",self.factory):
            worker._run_job(job_id)
        db.expire_all()
        return db.get(ToolJob,job_id).status

    async def test_meta_disconnect_and_worker(self):
        await self.disconnect()
        with self.factory() as s:
            self.assertEqual(s.query(ChatMessage).one().role,"USER")
            self.assertEqual(s.query(AgentRunTrace).count(),1)
            report=s.query(PsychologicalReport).one()
            self.assertEqual(report.risk_level,"HIGH")
            self.assertEqual(s.query(ToolJob).count(),3)
            ToolQueueService(s,self.cfg).enqueue_report(report.id,report.risk_level)
            ids=[x.id for x in s.query(ToolJob).order_by(ToolJob.id)]
        self.assertEqual(len(ids),3)
        self.assertEqual([self.execute(i) for i in ids],["SUCCESS"]*3)
        self.assertEqual(self.db.query(RiskCase).count(),1)
        self.assertEqual(self.db.query(ExcelRecord).count(),1)

    async def test_partial_reply_and_recovery(self):
        s=self.stream()
        await anext(s)
        self.assertIn("event: token",await anext(s))
        await s.aclose()
        self.assertEqual(self.db.query(ChatMessage).count(),1)
        self.db.query(ToolJob).update({"status":"RUNNING"})
        self.db.commit()
        with patch("app.services.tool_queue.SessionLocal",self.factory):
            ToolQueueWorker(self.cfg)._recover_running_jobs()
        self.assertEqual(self.db.query(ToolJob).filter_by(status="PENDING").count(),3)

    async def test_model_interrupted(self):
        async def broken(*a):
            yield "fragment"
            raise RuntimeError("private")
        with patch.object(self.chat.ai,"stream",broken):
            events="".join([e async for e in self.stream()])
        self.assertIn("event: error",events)
        self.assertNotIn("event: done",events)
        self.assertNotIn("private",events)
        self.assertEqual(self.db.query(ChatMessage).count(),1)
        self.assertEqual(self.db.query(ToolJob).count(),3)

    async def test_outbox_rolls_back(self):
        with patch.object(ToolQueueService,"enqueue_report",side_effect=RuntimeError("cancel")):
            self.assertIn("event: error",await anext(self.stream()))
        for table in (ChatSession,ChatMessage,PsychologicalReport,AgentRunTrace,ToolJob):
            self.assertEqual(self.db.query(table).count(),0)

    async def test_ledger_replay_after_file_was_saved(self):
        await self.disconnect()
        tools=ToolOrchestrationService(self.db,self.cfg)
        report=self.db.query(PsychologicalReport).one()
        tools.write_excel(report)
        self.db.query(ExcelRecord).delete()
        self.db.commit()
        tools.write_excel(report)
        book=load_workbook(self.cfg.excel_path)
        self.assertEqual(book.active.max_row,2)
        book.close()

    async def test_dead_dependency_does_not_loop(self):
        await self.disconnect()
        db=self.db
        job=db.query(ToolJob).filter_by(kind="ALERT_SEND").one()
        db.get(ToolJob,job.depends_on_job_id).status="DEAD"
        db.commit()
        self.assertEqual(self.execute(job.id),"DEAD")
        ToolQueueService(db,self.cfg).enqueue_report(job.report_id,"HIGH")
        self.assertEqual(db.get(ToolJob,job.id).status,"DEAD")

    async def test_handoff_api_and_privacy(self):
        db=self.db
        sid=await self.disconnect("我最近一直失眠，帮我看看")
        self.assertEqual(db.query(PsychologicalReport).one().risk_level,"MEDIUM")
        for i in [j.id for j in db.query(ToolJob).order_by(ToolJob.id)]:
            self.assertEqual(self.execute(i),"SUCCESS")
        cid=db.query(RiskCase).one().id
        route=f"/api/admin/cases/{cid}/handoff"
        inbox=f"/api/chat/sessions/{sid}/handoff"
        student=self.user.username
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app),base_url="http://test") as c:
            async def req(name,path=route,status=200,**body):
                response=await c.request("POST" if body else "GET",path,auth=(name,"local"),json=body or None)
                self.assertEqual(response.status_code,status,response.text[:150])
                return response.json()
            self.assertEqual((await c.get(route)).status_code,401)
            await req(student,status=403,action="claim")
            await req("manager",inbox,403)
            await req("manager",action="claim")
            listing=await req("other","/api/admin/cases")
            self.assertEqual(listing[0]["status"],"ACKNOWLEDGED")
            self.assertNotIn("summary",listing[0])
            await req("other",status=409,action="claim")
            await req("other",status=409,action="note",text="x")
            await req("manager",action="note",text="internal only")
            await req(student,"/api/chat/stream",409,sessionId=sid,message="blocked")
            self.assertEqual(db.query(ChatMessage).count(),1)
            await req("manager",action="send",text="public",key="unique-000001")
            await req("manager",action="send",text="public",key="unique-000001")
            await req("manager",status=409,action="send",text="other",key="unique-000001")
            self.assertEqual((await req("other"))["messages"],[])
            self.assertEqual((await req("other"))["notes"],[])
            await req("other",f"/api/admin/cases/{cid}/notes",404)
            self.assertIsNone((await req("peer",inbox))["id"])
            await req("peer",inbox,404,id=cid,text="bad",key="unique-000002")
            info=await req(student,inbox)
            self.assertTrue(info["active"])
            self.assertNotIn("internal",str(info))
            self.assertEqual(len(info["messages"]),1)
            before=info["messages"][0]["id"]
            reply=await req(student,inbox,id=cid,text="received",key="unique-000002")
            self.assertEqual(reply["messages"][-1]["side"],"student")
            await req("manager",status=409,action="close",text="late",seen=before)
            last=reply["messages"][-1]["id"]
            await req("manager",status=422,action="close",text=" ",seen=last)
            done=await req("manager",action="close",text="done",seen=last)
            self.assertEqual(done["status"],"CLOSED")
            self.assertEqual(len(done["notes"]),3)
            self.assertFalse((await req(student,inbox))["active"])
            await req(student,inbox,409,id=cid,text="late",key="unique-000003")
            self.assertEqual(db.query(HandoffMessage).count(),2)
            self.assertEqual(db.query(ChatMessage).count(),1)
            with patch("app.api.routes.get_settings",return_value=self.cfg):
                # Reproduce the reported topic change, not just a completed stream.
                before_jobs=db.query(ToolJob).count()
                resp=await c.post("/api/chat/stream",auth=(student,"local"),
                    json=dict(sessionId=sid,message="请简单解释一下 Python 字典，并举一个例子。"))
                self.assertEqual(resp.status_code,200)
                self.assertIn("event: done",resp.text)
                events=[json.loads(line[6:]) for line in resp.text.splitlines() if line.startswith("data: ")]
                answer="".join(e["content"] for e in events if e["type"]=="token")
                self.assertIn("键值对",answer)
                self.assertIn('["数学"]',answer)
                self.assertNotIn("心理中心",answer)
                self.assertTrue(all(e["sessionId"]==sid for e in events))
                db.expire_all()
                self.assertEqual(db.query(ToolJob).count(),before_jobs)
                self.assertEqual(db.query(RiskCase).one().status,"CLOSED")
                self.assertEqual(db.query(HandoffMessage).count(),2)
                self.assertEqual(db.query(ChatMessage).order_by(ChatMessage.id.desc()).first().content,answer)
                last=db.query(AgentRunTrace).order_by(AgentRunTrace.id.desc()).first()
                self.assertEqual((last.intent,last.risk_level,last.report_id),("CHAT","LOW",None))
                self.assertNotIn("internal only",last.response_messages_json)
                self.assertNotIn("received",last.response_messages_json)

    async def test_one_owner_per_session_and_late_alert(self):
        sid=await self.disconnect()
        stream=self.stream(sid=sid)
        await anext(stream)
        await stream.aclose()
        tools=ToolOrchestrationService(self.db,self.cfg)
        a,b=[tools.create_case(r) for r in self.db.query(PsychologicalReport).all()]
        handoff.act(self.db,a.id,"manager","claim")
        with self.assertRaises(handoff.Conflict):
            handoff.act(self.db,b.id,"other","claim")
        tools.send_case_alert(a)
        self.db.refresh(a)
        self.assertEqual(a.status,"ACKNOWLEDGED")
        handoff.act(self.db,a.id,"manager","close","done",0)
        handoff.act(self.db,b.id,"other","claim")
        self.assertEqual(handoff.active(self.db,sid,self.user.id).id,b.id)


class MockRoutingTests(unittest.TestCase):
    def setUp(self):
        self.client=AiClient(Settings(_env_file=None,ai_provider="mock"))
        self.root=PromptTemplates.answer_system_prompt(IntentType.CHAT,RiskLevel.LOW,"","")

    def chat(self,text,*history):
        return self.client.complete([self.root,*history,AiMessage(role="user",content=text)])

    def test_general_question_without_history(self):
        self.assertIn("键值对",self.chat("请简单解释一下 Python 字典，并举一个例子。"))
        self.assertIn("键值对",self.chat("Python 里面的 dict 是什么？"))
        self.assertIn("下标",self.chat("Python 列表跟字典有什么区别？"))
        self.assertIn("append",self.chat("python list 怎么追加元素？"))

    def test_unknown_does_not_assume_an_emotional_problem(self):
        answer=self.chat("帮我翻译一句法语。")
        self.assertIn("模拟",answer)
        self.assertNotIn("困扰",answer)
        self.assertNotIn("安全",answer)
        self.assertNotIn("心理",answer)
        self.assertNotIn("键值对",self.chat("新华字典在哪里买？"))

    def test_old_summary_cannot_change_the_current_task(self):
        old=AiMessage(role="system",content="历史摘要：意图分类器、严格 JSON、高风险处理规则")
        self.assertIn("键值对",self.chat("Python 字典是什么",old))
        self.assertIn("你好",self.chat("你好",old))

    def test_support_and_safety_take_priority(self):
        msg=AiMessage(role="user",content="最近写 Python 字典作业有压力，失眠")
        for intent,risk in ((IntentType.CONSULT,RiskLevel.MEDIUM),(IntentType.RISK,RiskLevel.HIGH)):
            prompt=PromptTemplates.answer_system_prompt(intent,risk,"","")
            answer=self.client.complete([prompt,msg])
            self.assertNotIn("键值对",answer)
            self.assertIn("睡眠" if risk==RiskLevel.MEDIUM else "紧急服务",answer)
