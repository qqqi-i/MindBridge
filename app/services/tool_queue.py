from __future__ import annotations

import json
import logging
import threading
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.database import SessionLocal
from app.core.enums import RiskLevel, ToolJobKind, ToolJobStatus, ToolStatus
from app.models.entities import DeadLetterRecord, ExcelRecord, PsychologicalReport, ToolAuditRecord, ToolJob
from app.services.tool_governance import ToolGovernanceService, ToolPolicyRegistry
from app.services.tools import ToolOrchestrationService


logger = logging.getLogger(__name__)


class ToolQueueService:
    def __init__(self, db: Session, settings: Settings):
        self.db = db
        self.settings = settings

    def enqueue_report(self, report_id: int, risk_level: str | None, *, commit: bool = True) -> list[ToolJob]:
        excel_job = self._find_or_create(ToolJobKind.EXCEL_REPORT.value, report_id)
        jobs = [excel_job]
        case_job = None
        if risk_level in {RiskLevel.MEDIUM.value, RiskLevel.HIGH.value}:
            case_job = self._find_or_create(ToolJobKind.CASE_CREATE.value, report_id)
            jobs.append(case_job)
        if risk_level == RiskLevel.HIGH.value:
            alert_job = self._find_or_create(ToolJobKind.ALERT_SEND.value, report_id, case_job.id if case_job else None)
            jobs.append(alert_job)
        if commit:
            self.db.commit()
        return jobs

    def _find_or_create(self, kind: str, report_id: int, depends_on_job_id: int | None = None) -> ToolJob:
        existing = (
            self.db.query(ToolJob)
            .filter(ToolJob.report_id == report_id, ToolJob.kind == kind)
            .first()
        )
        if existing is not None:
            return existing
        job = ToolJob(
            report_id=report_id,
            kind=kind,
            status=ToolJobStatus.PENDING.value,
            attempts=0,
            max_attempts=self.settings.tool_queue_max_attempts,
            depends_on_job_id=depends_on_job_id,
            run_after=datetime.utcnow(),
            last_error="",
        )
        self.db.add(job)
        self.db.flush()
        return job


class RateLimiter:
    def __init__(self, limit_per_minute: int):
        self.limit = max(0, limit_per_minute)
        self.events: deque[float] = deque()
        self.lock = threading.Lock()

    def allow(self) -> tuple[bool, float]:
        if self.limit <= 0:
            return True, 0.0
        now_ts = time.monotonic()
        with self.lock:
            while self.events and now_ts - self.events[0] >= 60.0:
                self.events.popleft()
            if len(self.events) < self.limit:
                self.events.append(now_ts)
                return True, 0.0
            retry_after = max(1.0, 60.0 - (now_ts - self.events[0]))
            return False, retry_after


class ToolQueueWorker:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.stop_event = threading.Event()
        self.dispatcher: threading.Thread | None = None
        self.excel_executor = ThreadPoolExecutor(
            max_workers=max(1, settings.tool_queue_excel_workers),
            thread_name_prefix="mindbridge-excel",
        )
        self.email_executor = ThreadPoolExecutor(
            max_workers=max(1, settings.tool_queue_email_workers),
            thread_name_prefix="mindbridge-email",
        )
        self.email_limiter = RateLimiter(settings.alert_email_rate_limit_per_minute)

    def start(self) -> None:
        if not self.settings.tool_queue_enabled or self.dispatcher is not None:
            return
        self._recover_running_jobs()
        self.dispatcher = threading.Thread(target=self._loop, name="mindbridge-tool-dispatcher", daemon=True)
        self.dispatcher.start()

    def stop(self) -> None:
        self.stop_event.set()
        if self.dispatcher is not None:
            self.dispatcher.join(timeout=5)
        self.excel_executor.shutdown(wait=False, cancel_futures=True)
        self.email_executor.shutdown(wait=False, cancel_futures=True)

    def _loop(self) -> None:
        while not self.stop_event.is_set():
            try:
                self._dispatch_once()
            except Exception:
                logger.exception("Tool queue dispatch failed")
            self.stop_event.wait(self.settings.tool_queue_poll_interval_seconds)

    def _dispatch_once(self) -> None:
        db = SessionLocal()
        try:
            now = datetime.utcnow()
            jobs = (
                db.query(ToolJob)
                .filter(ToolJob.status == ToolJobStatus.PENDING.value, ToolJob.run_after <= now)
                .order_by(ToolJob.created_at.asc())
                .limit(self.settings.tool_queue_batch_size)
                .all()
            )
            for job in jobs:
                job_id = job.id
                changed = db.query(ToolJob).filter(
                    ToolJob.id == job_id, ToolJob.status == ToolJobStatus.PENDING.value,
                    ToolJob.run_after <= now
                ).update({"status":"RUNNING","updated_at":datetime.utcnow()}, synchronize_session=False)
                db.commit()
                if changed != 1:
                    continue
                try:
                    self._executor_for(job).submit(self._run_job, job_id)
                except RuntimeError:
                    self._requeue(db, job, "执行池未就绪，等待下次调度", 2)
                    raise
        finally:
            db.close()

    def _executor_for(self, job: ToolJob) -> ThreadPoolExecutor:
        if job.kind in {ToolJobKind.EXCEL_REPORT.value, ToolJobKind.CASE_CREATE.value}:
            return self.excel_executor
        return self.email_executor

    def _run_job(self, job_id: int) -> None:
        db = SessionLocal()
        audit_id = None
        original_attempts = None
        completed = False
        denied = False
        try:
            job = db.get(ToolJob, job_id)
            if job is None or job.status != ToolJobStatus.RUNNING.value:
                return
            report = db.get(PsychologicalReport, job.report_id)
            original_attempts = job.attempts
            # 非法任务不进入依赖等待。正常等待和限流不算一次工具调用。
            allowed, _, _ = ToolPolicyRegistry.authorize(job.kind, report)
            if allowed:
                if job.depends_on_job_id:
                    dep = db.get(ToolJob, job.depends_on_job_id)
                    if (dep is None or dep.id == job.id or dep.report_id != job.report_id
                        or dep.status == ToolJobStatus.DEAD.value
                        or job.kind == "ALERT_SEND" and dep.kind != "CASE_CREATE"
                        or job.kind == "RISK_ALERT" and dep.kind != "EXCEL_REPORT"):
                        self._fail_or_dead_letter(db, job_id,
                            RuntimeError("前置任务失效，需人工复核"), terminal=True)
                        return
                if not self._dependency_ready(db, job):
                    self._requeue(db, job, self._dependency_wait_reason(job), 2.0)
                    return
                if job.kind in {ToolJobKind.RISK_ALERT.value, ToolJobKind.ALERT_SEND.value}:
                    ready, retry_after = self.email_limiter.allow()
                    if not ready:
                        self._requeue(db, job, "邮件预警限流中，稍后重试", retry_after)
                        return
                job.attempts += 1
                job.updated_at = datetime.utcnow()
            # start_job 在调用工具前持久化决策和本轮尝试数，写入失败则不执行。
            governance = ToolGovernanceService(db)
            audit = governance.start_job(job, report)
            audit_id = audit.id
            if not audit.allowed:
                denied = True
                self._fail_or_dead_letter(db, job_id, RuntimeError("工具策略拒绝执行"), terminal=True)
                return
            self._execute(db, job, report)
            completed = True
            job.status = ToolJobStatus.SUCCESS.value
            job.last_error = ""
            job.updated_at = datetime.utcnow()
            governance.finish(audit, "SUCCESS", "工具任务执行成功")
        except Exception as exc:
            db.rollback()
            try:
                if original_attempts is None:
                    raise
                if completed:
                    # 若仅最后一次提交失败，只补交结果，不能在此处再调用工具。
                    job = db.get(ToolJob, job_id)
                    audit = db.get(ToolAuditRecord, audit_id)
                    job.status = ToolJobStatus.SUCCESS.value
                    job.last_error = ""
                    job.updated_at = datetime.utcnow()
                    ToolGovernanceService(db).finish(audit, "SUCCESS", "工具任务执行成功")
                elif denied:
                    self._fail_or_dead_letter(db, job_id, RuntimeError("工具策略拒绝执行"), terminal=True)
                else:
                    if audit_id is not None:
                        audit = db.get(ToolAuditRecord, audit_id)
                        if audit is not None and audit.status == "AUTHORIZED":
                            audit.status = "FAILED"
                            audit.reason = "工具执行异常"
                            audit.updated_at = datetime.utcnow()
                    else:
                        # 执行准备失败也需要有界退避，避免持续调度同一失败任务。
                        current = db.get(ToolJob, job_id)
                        if current and current.attempts == original_attempts:
                            current.attempts += 1
                    self._fail_or_dead_letter(db, job_id, exc)
            except Exception:
                db.rollback()
                logger.exception("Failed to persist tool job outcome")
        finally:
            db.close()

    def _execute(self, db: Session, job: ToolJob, report: PsychologicalReport) -> None:
        tools = ToolOrchestrationService(db, self.settings)
        if job.kind == ToolJobKind.EXCEL_REPORT.value:
            record = tools.write_excel(report)
            if record.status != ToolStatus.SUCCESS.value:
                raise RuntimeError(record.message)
            return
        if job.kind == ToolJobKind.CASE_CREATE.value:
            tools.create_case(report)
            return
        if job.kind == ToolJobKind.ALERT_SEND.value:
            case = tools.create_case(report)
            record = tools.send_case_alert(case)
            if record.status != ToolStatus.SUCCESS.value:
                raise RuntimeError(record.message)
            return
        if job.kind == ToolJobKind.RISK_ALERT.value:
            record = tools.notify(report)
            if record.status != ToolStatus.SUCCESS.value:
                raise RuntimeError(record.message)
            return
        raise RuntimeError(f"unknown tool job kind: {job.kind}")

    def _dependency_ready(self, db: Session, job: ToolJob) -> bool:
        if job.kind not in {ToolJobKind.RISK_ALERT.value, ToolJobKind.ALERT_SEND.value}:
            return True
        if job.depends_on_job_id:
            dependency = db.get(ToolJob, job.depends_on_job_id)
            return dependency is not None and dependency.status == ToolJobStatus.SUCCESS.value
        if job.kind == ToolJobKind.ALERT_SEND.value:
            from app.models.entities import RiskCase

            return db.query(RiskCase).filter(RiskCase.report_id == job.report_id).first() is not None
        return (
            db.query(ExcelRecord)
            .filter(ExcelRecord.report_id == job.report_id, ExcelRecord.status == ToolStatus.SUCCESS.value)
            .first()
            is not None
        )

    def _dependency_wait_reason(self, job: ToolJob) -> str:
        if job.kind == ToolJobKind.ALERT_SEND.value:
            return "等待风险个案创建成功后再发送预警"
        return "等待 Excel 台账写入成功后再发送预警"

    def _requeue(self, db: Session, job: ToolJob, reason: str, delay_seconds: float) -> None:
        job.status = ToolJobStatus.PENDING.value
        job.last_error = reason
        job.run_after = datetime.utcnow() + timedelta(seconds=max(1.0, delay_seconds))
        job.updated_at = datetime.utcnow()
        db.add(job)
        db.commit()

    def _fail_or_dead_letter(self, db: Session, job_id: int, exc: Exception, *, terminal: bool = False) -> None:
        job = db.get(ToolJob, job_id)
        if job is None:
            return
        message = f"{type(exc).__name__}: {exc}"
        job.last_error = message
        job.updated_at = datetime.utcnow()
        if terminal or job.attempts >= job.max_attempts:
            job.status = ToolJobStatus.DEAD.value
            db.add(
                DeadLetterRecord(
                    job_id=job.id,
                    report_id=job.report_id,
                    kind=job.kind,
                    reason=message,
                    payload=json.dumps(
                        {"reportId": job.report_id, "kind": job.kind, "attempts": job.attempts},
                        ensure_ascii=False,
                    ),
                )
            )
        else:
            job.status = ToolJobStatus.PENDING.value
            job.run_after = datetime.utcnow() + timedelta(seconds=self.settings.tool_queue_retry_delay_seconds * max(1, job.attempts))
        db.add(job)
        db.commit()

    def _recover_running_jobs(self) -> None:
        db = SessionLocal()
        try:
            rows = db.query(ToolJob).filter(ToolJob.status == ToolJobStatus.RUNNING.value).all()
            for job in rows:
                pending = db.query(ToolAuditRecord).filter(
                    ToolAuditRecord.job_id == job.id,
                    ToolAuditRecord.status == "AUTHORIZED",
                ).all()
                for audit in pending:
                    audit.status = "INTERRUPTED"
                    audit.reason = "服务重启，执行结果未确认"
                    audit.updated_at = datetime.utcnow()
                job.status = ToolJobStatus.PENDING.value
                job.last_error = "服务重启后恢复未完成任务"
                job.run_after = datetime.utcnow()
                job.updated_at = datetime.utcnow()
                db.add(job)
            db.commit()
        finally:
            db.close()


_worker: ToolQueueWorker | None = None


def get_tool_queue_worker(settings: Settings) -> ToolQueueWorker:
    global _worker
    if _worker is None:
        _worker = ToolQueueWorker(settings)
    return _worker
