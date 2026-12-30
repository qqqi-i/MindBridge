"""只在独立的内存数据库测试。无需启动服务。"""
import unittest
from datetime import datetime, timedelta

from fastapi import FastAPI, HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.api.routes import chat_sessions, chat_conversation, rename_chat_session, router
from app.core.database import Base
from app.models.entities import ChatMessage, ChatSession, UserAccount
from app.schemas.dtos import ChatTitleRequest


class XinyuTitleTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite:///:memory:")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        self.open_db = sessionmaker(bind=engine)
        self.db = self.open_db()
        self.addCleanup(self.db.close)
        self.student = self.account("student")
        self.other = self.account("someone")
        self.admin = self.account("admin", "ROLE_USER,ROLE_ADMIN")
        self.db.flush()
        t = datetime(2026, 1, 4, 12)
        self.original = "期末复习" * 13
        a = ChatSession(public_id="a", user_id=self.student.id, title=self.original[:36], updated_at=t)
        b = ChatSession(public_id="b", user_id=self.student.id, title="第二段", updated_at=t+timedelta(days=1))
        self.db.add_all([a,b])
        self.db.flush()
        for role, value in [("SYSTEM","内部"), ("USER",self.original), ("ASSISTANT","答复"), ("USER","追问")]:
            self.db.add(ChatMessage(user_id=self.student.id,session_id=a.id,role=role,content=value,created_at=t))
        self.db.commit()

    def account(self, username, roles="ROLE_USER"):
        account = UserAccount(username=username, display_name=username,password_hash="unused",roles_csv=roles)
        self.db.add(account)
        return account

    def change(self, title, user=None, sid="a"):
        return rename_chat_session(sid,ChatTitleRequest(title=title),user or self.student,self.db)

    def test_patch_is_registered(self):
        app = FastAPI()
        app.include_router(router)
        methods = app.openapi()["paths"]["/api/chat/sessions/{session_id}"]
        self.assertIn("get",methods)
        self.assertIn("patch",methods)
        self.assertTrue(methods["patch"]["requestBody"]["required"])

    def test_persists_without_moving_or_editing_messages(self):
        old = chat_sessions(self.student,self.db)
        before = chat_conversation("a",self.student,self.db)
        self.assertEqual(self.change("  KNN 期末复习 🌿  ").title,"KNN 期末复习 🌿")
        with self.open_db() as fresh:
            index = chat_sessions(self.student,fresh)
            after = chat_conversation("a",self.student,fresh)
            self.assertEqual([s.sessionId for s in index],["b","a"])
            self.assertEqual(index[1].updatedAt,old[1].updatedAt)
            self.assertEqual(index[0],old[0])
            self.assertEqual(index[1].title,after.title)
            self.assertEqual(after.title,"KNN 期末复习 🌿")
            self.assertEqual(before.messages,after.messages)

    def test_restore_first_question(self):
        self.change("第一次")
        self.change("第二次")
        self.assertEqual(self.change(None).title,self.original[:36])
        self.assertEqual(chat_conversation("a",self.student,self.db).title,self.original[:36])

    def test_empty_session_keeps_title(self):
        with self.assertRaises(HTTPException) as error:
            self.change(None,sid="b")
        self.assertEqual(error.exception.status_code,409)
        self.assertEqual(chat_conversation("b",self.student,self.db).title,"第二段")

    def test_only_owner(self):
        for user, sid, code in [(self.other,"a",404),(self.student,"missing",404),(self.admin,"a",403)]:
            for label in ["无权限修改", None]:
                with self.assertRaises(HTTPException) as error:
                    self.change(label, user, sid)
                self.assertEqual(error.exception.status_code,code)
        self.assertEqual(chat_conversation("a",self.student,self.db).title,self.original[:36])

    def test_validation(self):
        for bad in ["", "　 ", "\u200b", "甲\n乙", "0"*49, 11, False, []]:
            with self.assertRaises(ValidationError):
                ChatTitleRequest(title=bad)
        with self.assertRaises(ValidationError):
            ChatTitleRequest.model_validate({})
        self.assertEqual(self.change("屿"*48).title, "屿"*48)
