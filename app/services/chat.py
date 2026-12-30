from __future__ import annotations

import json
import logging

from sqlalchemy.orm import Session

from app.agents.harness import MindBridgeAgentHarness
from app.core.config import Settings
from app.models.entities import UserAccount
from app.schemas.dtos import ChatRequest, ChatStreamEvent
from app.services.agent_models import AgentModelRegistry


logger = logging.getLogger(__name__)


class ChatService:
    def __init__(self, db: Session, settings: Settings):
        self.db = db
        self.settings = settings
        self.ai = AgentModelRegistry(settings).client_for("ResponseAgent")
        self.agent_harness = MindBridgeAgentHarness(db, settings)

    async def stream_chat(self, user: UserAccount, request: ChatRequest):
        try:
            outcome = self.agent_harness.run(user, request)
            # Legacy direct mode has no outbox. Dispatch it before the first yield as well.
            if outcome.tool_plan.requires_tools and not outcome.tool_plan.persisted:
                await self.agent_harness.dispatch_tools(outcome.tool_plan)
            sid = outcome.session.public_id
        except Exception as exc:
            self.db.rollback()
            logger.warning("Turn preparation failed (%s)", type(exc).__name__)
            yield sse("error", {"type":"error", "content":"本轮未完成，请核对历史。"})
            return
        yield sse("meta", ChatStreamEvent(type="meta", sessionId=sid).model_dump(by_alias=True))
        assistant = []
        try:
            async for token in self.ai.stream(outcome.response_messages):
                assistant.append(token)
                yield sse("token", ChatStreamEvent(type="token", sessionId=sid, content=token).model_dump())
            reply = "".join(assistant)
            if not reply.strip():
                raise ValueError("Empty response")
            self.agent_harness.save_assistant_message(user, outcome.session, reply)
        except Exception as exc:
            self.db.rollback()
            logger.warning("Reply incomplete (%s)", type(exc).__name__)
            yield sse("error", {"type":"error","sessionId":sid,"content":"未确认回复完成，请核对历史。"})
            return
        yield sse("done", ChatStreamEvent(type="done", sessionId=sid).model_dump())


def sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False, default=str)}\n\n"
