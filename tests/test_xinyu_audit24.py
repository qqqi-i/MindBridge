"""离线鉴权、工具策略和审计测试。只使用独立内存数据库和模拟工具。"""
import asyncio
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from uuid import uuid4

import httpx
from fastapi import FastAPI
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.routes import router
from app.core.config import Settings
from app.core.database import Base, get_db
from app.core.security import hash_password
from app.models.entities import (
    UserAccount, PsychologicalReport, ToolAuditRecord, ToolJob, DeadLetterRecord, ChatSession,
)
from app.services.tool_queue import ToolQueueWorker
from app.services.tool_governance import ToolGovernanceService
from app.services.report import ReportService


class AuditTests(unittest.TestCase):
    def setUp(self):
        engine=create_engine("sqlite://", connect_args={"check_same_thread":False},poolclass=StaticPool)
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        sessions=sessionmaker(bind=engine)
        self.db=sessions()
        self.addCleanup(self.db.close)
        settings=Settings(_env_file=None, ai_provider="mock", tool_queue_enabled=True, alert_email_delivery_mode="log")
        self.worker=ToolQueueWorker(settings)
        self.addCleanup(self.worker.stop)
        self.patcher=patch("app.services.tool_queue.SessionLocal",sessions)
        self.patcher.start()
        self.addCleanup(self.patcher.stop)
        tools=patch("app.services.tool_queue.ToolOrchestrationService")
        self.factory=tools.start()
        self.addCleanup(tools.stop)
        self.tools=self.factory.return_value
        self.tools.write_excel.return_value=SimpleNamespace(status="SUCCESS")
        self.tools.send_case_alert.return_value=SimpleNamespace(status="SUCCESS")
        self.password=uuid4().hex
        for i,name in enumerate(("student","admin"),1):
            self.db.add(UserAccount(id=i,username=name,password_hash=hash_password(self.password),
                display_name=name,roles_csv="ROLE_ADMIN" if i==2 else "ROLE_USER"))
        self.db.add(ChatSession(id=1,public_id="TEST",user_id=1,title="test"))
        self.db.add(PsychologicalReport(id=1,user_id=1,session_id=1,content="PRIVATE",intent="CONSULT",
            emotion="NORMAL",emotion_score=0,risk_level="LOW",confidence=1,summary="PRIVATE"))
        self.db.commit()

    def job(self, kind="EXCEL_REPORT",report=1,dependency=None):
        target=ToolJob(kind=kind,report_id=report,status="RUNNING",attempts=0,max_attempts=2,depends_on_job_id=dependency)
        self.db.add(target)
        self.db.commit()
        return target.id

    def run_job(self,jid):
        self.worker._run_job(jid)
        self.db.expire_all()
        return self.db.get(ToolJob,jid)

    def audits(self):
        return self.db.query(ToolAuditRecord).order_by(ToolAuditRecord.id).all()

    def test_approved_and_duplicate_dispatch(self):
        jid=self.job()
        self.assertEqual(self.run_job(jid).status,"SUCCESS")
        self.run_job(jid)
        self.tools.write_excel.assert_called_once()
        record,=ReportService(self.db).tool_audits()
        self.assertEqual((record.status,record.allowed,record.jobId),("SUCCESS",True,jid))
        self.assertEqual(record.payload["attempts"],1)
        self.assertEqual(record.payload["riskLevel"],"LOW")
        self.assertNotIn("PRIVATE",str(record))

    def test_denied_before_dependency_no_execution_no_retry(self):
        for kind,report in [("ALERT_SEND",1),("CASE_CREATE",1),("RISK_ALERT",1),("UNKNOWN",1),("EXCEL_REPORT",999)]:
            jid=self.job(kind,report)
            job=self.run_job(jid)
            self.assertEqual((job.status,job.attempts),("DEAD",0))
            self.run_job(jid)
        self.factory.assert_not_called()
        self.assertEqual(self.db.query(DeadLetterRecord).count(),5)
        self.assertEqual([(a.allowed,a.status) for a in self.audits()],[(False,"BLOCKED")]*5)

    def test_failed_attempt_then_success(self):
        jid=self.job()
        self.tools.write_excel.side_effect=[RuntimeError("PRIVATE"),SimpleNamespace(status="SUCCESS")]
        job=self.run_job(jid)
        self.assertEqual((job.status,job.attempts),("PENDING",1))
        job.status="RUNNING"
        self.db.commit()
        self.assertEqual(self.run_job(jid).status,"SUCCESS")
        records=self.audits()
        self.assertEqual([x.status for x in records],["FAILED","SUCCESS"])
        self.assertTrue(all(x.allowed and "PRIVATE" not in x.reason for x in records))

    def test_error_does_not_mean_denied(self):
        self.tools.write_excel.side_effect=RuntimeError("test")
        jid=self.job()
        row=self.run_job(jid)
        row.status="RUNNING"
        self.db.commit()
        self.assertEqual(self.run_job(jid).status,"DEAD")
        self.assertEqual([(x.status,x.allowed) for x in self.audits()],[("FAILED",True)]*2)

    def test_wait_and_throttle_do_not_record_fake_attempts(self):
        self.db.get(PsychologicalReport,1).risk_level="HIGH"
        self.db.commit()
        ref=self.job("CASE_CREATE")
        jid=self.job("ALERT_SEND",1,ref)
        self.assertEqual(self.run_job(jid).status,"PENDING")
        self.db.get(ToolJob,ref).status="SUCCESS"
        self.db.get(ToolJob,jid).status="RUNNING"
        self.db.commit()
        with patch.object(self.worker.email_limiter,"allow",return_value=(False,1)):
            self.assertEqual(self.run_job(jid).attempts,0)
        self.assertEqual(self.audits(),[])
        self.factory.assert_not_called()
        self.db.get(ToolJob,jid).status="RUNNING"
        self.db.commit()
        self.assertEqual(self.run_job(jid).status,"SUCCESS")
        self.tools.send_case_alert.assert_called_once()
        self.assertEqual(self.audits()[0].status,"SUCCESS")

    def test_no_tool_if_audit_cannot_start(self):
        jid=self.job()
        with patch.object(ToolGovernanceService,"start_job",side_effect=RuntimeError("storage unavailable")):
            self.assertEqual(self.run_job(jid).status,"PENDING")
        self.factory.assert_not_called()

    def test_recovery_marks_unconfirmed_attempt(self):
        jid=self.job()
        ToolGovernanceService(self.db).start_job(self.db.get(ToolJob,jid),self.db.get(PsychologicalReport,1))
        self.worker._recover_running_jobs()
        self.db.expire_all()
        self.assertEqual(self.audits()[0].status,"INTERRUPTED")
        self.assertEqual(self.db.get(ToolJob,jid).status,"PENDING")

    def test_retry_only_result_commit(self):
        jid=self.job()
        original=ToolGovernanceService.finish
        calls=[]
        def flaky(service,*args,**kwargs):
            calls.append(1)
            if len(calls)==1:
                raise RuntimeError("transient")
            return original(service,*args,**kwargs)
        with patch.object(ToolGovernanceService,"finish",flaky):
            self.assertEqual(self.run_job(jid).status,"SUCCESS")
        self.tools.write_excel.assert_called_once()
        self.assertEqual(self.audits()[0].status,"SUCCESS")

    def test_api_roles_and_live_registry(self):
        self.run_job(self.job())
        app=FastAPI()
        app.include_router(router)
        app.dependency_overrides[get_db]=lambda:self.db
        async def check():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://test") as client:
                for suffix in ("tool-audits","tool-policies","tool-jobs","dead-letters"):
                    path="/api/admin/"+suffix
                    self.assertEqual((await client.get(path)).status_code,401)
                    self.assertEqual((await client.get(path,auth=("student",self.password))).status_code,403)
                    response=await client.get(path,auth=("admin",self.password))
                    self.assertEqual(response.status_code,200)
                    if suffix=="tool-policies":
                        policy={x["name"]:x["allowedRisks"] for x in response.json()["policies"]}
                        self.assertEqual(policy["ALERT_SEND"],["HIGH"])
                        self.assertEqual(len(policy),4)
                    if suffix=="tool-audits":
                        self.assertEqual(response.json()[0]["status"],"SUCCESS")
                        self.assertNotIn("PRIVATE",response.text)
        asyncio.run(check())
