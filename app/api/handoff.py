from typing import Annotated, Literal
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import current_user, require_admin
from app.models.entities import UserAccount
from app.services import handoff

router = APIRouter()
Admin = Annotated[UserAccount, Depends(require_admin)]
Student = Annotated[UserAccount, Depends(current_user)]
Db = Annotated[Session, Depends(get_db)]


class Command(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["claim", "note", "close", "send"]
    text: str = Field(default="",max_length=500)
    seen: int = Field(default=0,ge=0)
    key: str | None = Field(default=None, pattern=r"^[a-zA-Z0-9-]{12,64}$")


class Letter(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: int = Field(gt=0)
    text: str = Field(min_length=1,max_length=500)
    key: str = Field(pattern=r"^[a-zA-Z0-9-]{12,64}$")


def guard(response, operation):
    response.headers["Cache-Control"]="no-store"
    try:
        return operation()
    except handoff.Conflict:
        raise HTTPException(409, "状态已改变，请刷新后确认")
    except LookupError:
        raise HTTPException(404, "记录不存在")
    except ValueError:
        raise HTTPException(422, "请检查填写内容")


@router.get("/api/admin/cases/{cid}/handoff")
def details(cid:int, user:Admin, db:Db, response:Response):
    return guard(response, lambda:handoff.admin_view(db,cid,user.username))


@router.post("/api/admin/cases/{cid}/handoff")
def change(cid:int, item:Command, user:Admin, db:Db, response:Response):
    def run():
        if item.action=="send":
            if not item.key:
                raise ValueError()
            handoff.send(db,cid,user,item.text,item.key)
        else:
            handoff.act(db,cid,user.username,item.action,item.text,item.seen)
        return handoff.admin_view(db,cid,user.username)
    return guard(response,run)


def student_only(user):
    if "ROLE_ADMIN" in user.roles or "ROLE_USER" not in user.roles:
        raise HTTPException(403,"仅供学生使用")


@router.get("/api/chat/sessions/{key}/handoff")
def inbox(key:str,user:Student,db:Db,response:Response):
    student_only(user)
    return guard(response,lambda:handoff.student_view(db,key,user.id))


@router.post("/api/chat/sessions/{key}/handoff")
def send_letter(key:str,item:Letter,user:Student,db:Db,response:Response):
    student_only(user)
    def run():
        if not handoff.for_student(db,key,user.id).filter(handoff.RiskCase.id==item.id).first():
            raise LookupError()
        handoff.send(db,item.id,user,item.text,item.key,key)
        return handoff.student_view(db,key,user.id)
    return guard(response,run)
