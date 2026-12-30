"""Local case follow-up. Human messages and internal notes never enter AI history."""
from datetime import datetime
from sqlalchemy import func
from app.models.entities import ChatSession, PsychologicalReport, RiskCase, CaseNote, HandoffMessage
from app.services.privacy import PrivacySanitizer


class Conflict(Exception):
    pass


def _base(db):
    return db.query(RiskCase).join(PsychologicalReport, PsychologicalReport.id == RiskCase.report_id)


def for_student(db, session_key, uid):
    return (_base(db).join(ChatSession, ChatSession.id == PsychologicalReport.session_id)
            .filter(ChatSession.public_id == session_key, ChatSession.user_id == uid,
                    PsychologicalReport.user_id == uid))


def active(db, session_key, uid):
    return for_student(db, session_key, uid).filter(RiskCase.status == "ACKNOWLEDGED").first()


def _lock(db, cid):
    # One writer per conversation, even when two different reports are being claimed.
    row = (db.query(PsychologicalReport.session_id).join(RiskCase, RiskCase.report_id == PsychologicalReport.id)
           .filter(RiskCase.id == cid).one_or_none())
    if not row:
        raise LookupError()
    if db.query(ChatSession).filter_by(id=row[0]).update(
            {ChatSession.updated_at: ChatSession.updated_at}, synchronize_session=False) != 1:
        raise LookupError()
    return db.query(RiskCase).filter_by(id=cid).populate_existing().one(), row[0]


def clean(text, required=True):
    text = text.strip()
    if (required and not text) or len(text) > 500 or any(ord(c)<32 and c not in '\n\r\t' for c in text):
        raise ValueError("invalid text")
    return PrivacySanitizer().sanitize(text)


def _last(db, cid):
    return db.query(func.max(HandoffMessage.id)).filter_by(case_id=cid).scalar() or 0


def act(db, cid, actor, op, text="", seen=None):
    try:
        if not actor.strip() or len(actor)>64:
            raise ValueError("unknown actor")
        row, sid = _lock(db, cid)
        at = datetime.utcnow()
        if op == "claim":
            if row.status not in ("OPEN","ALERT_SENT") or _base(db).filter(
                    PsychologicalReport.session_id == sid, RiskCase.status == "ACKNOWLEDGED").first():
                raise Conflict()
            row.acknowledged_by = actor
            row.acknowledged_at = at
            row.status = "ACKNOWLEDGED"
            note = "确认接手" + (" · "+clean(text) if text.strip() else "")
        elif op in ("note", "close"):
            if row.status != "ACKNOWLEDGED" or row.acknowledged_by != actor:
                raise Conflict()
            note = ("结案 · " if op=="close" else "跟进 · ") + clean(text)
            if op == "close":
                if _last(db,cid) != seen:
                    raise Conflict()
                row.status = "CLOSED"
        else:
            raise ValueError("invalid operation")
        row.updated_at = at
        record = CaseNote(case_id=cid,actor=actor,note=note,created_at=at)
        db.add(record)
        db.commit()
        return record
    except Exception:
        db.rollback()
        raise


def send(db, cid, user, text, key, session_key=None):
    try:
        row, sid = _lock(db, cid)
        if session_key is not None:
            if not for_student(db,session_key,user.id).filter(RiskCase.id==cid).first():
                raise LookupError()
        elif row.acknowledged_by != user.username:
            raise Conflict()
        body = clean(text)
        existing = db.query(HandoffMessage).filter_by(case_id=cid, author_id=user.id, request_key=key).first()
        if existing:
            if existing.body != body:
                raise Conflict()
            db.rollback()
            return
        if row.status != "ACKNOWLEDGED":
            raise Conflict()
        row.updated_at = datetime.utcnow()
        db.add(HandoffMessage(case_id=cid, author_id=user.id, request_key=key, body=body,
                              side="student" if session_key else "staff"))
        db.commit()
    except Exception:
        db.rollback()
        raise


def messages(db, cid):
    items = db.query(HandoffMessage).filter_by(case_id=cid).order_by(HandoffMessage.id.desc()).limit(100).all()
    return [dict(id=m.id, side=m.side, text=m.body, at=m.created_at) for m in reversed(items)]


def admin_view(db,cid,actor):
    row = db.get(RiskCase, cid)
    if not row:
        raise LookupError()
    mine = row.acknowledged_by == actor
    notes = db.query(CaseNote).filter_by(case_id=cid).order_by(CaseNote.id.desc()).limit(100).all() if mine else []
    return dict(id=cid, status=row.status, mine=mine, at=row.acknowledged_at,
                summary=PrivacySanitizer().sanitize(row.summary or "")[:180] if mine else "",
                notes=[dict(id=n.id,actor=n.actor,text=PrivacySanitizer().sanitize(n.note),at=n.created_at)
                       for n in notes],
                messages=messages(db,cid) if mine else [])


def student_view(db, key, uid):
    row = active(db, key, uid)
    if not row:
        row = (for_student(db,key,uid).filter(RiskCase.status=="CLOSED")
               .order_by(RiskCase.updated_at.desc(), RiskCase.id.desc()).first())
    if not row:
        return {"active":False,"messages":[],"id":None}
    return {"active":row.status=="ACKNOWLEDGED","messages":messages(db,row.id),"id":row.id}
