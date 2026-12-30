from pathlib import Path

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import Base, engine
from app.core.security import hash_password
from app.models.entities import UserAccount
from app.services.knowledge import KnowledgeService


def create_schema() -> None:
    Base.metadata.create_all(bind=engine)


def seed_data(db: Session) -> None:
    if db.query(UserAccount).count() == 0:
        settings = get_settings()
        if not settings.demo_admin_password.strip() or not settings.demo_student_password.strip():
            raise RuntimeError("请先运行 python init_local.py 或在 .env 中配置两个演示密码。")
        if settings.demo_admin_password == settings.demo_student_password:
            raise RuntimeError("请为管理员和学生设置不同的演示密码。")
        admin = UserAccount(
            username="admin",
            display_name="Counselor Admin",
            password_hash=hash_password(settings.demo_admin_password),
        )
        admin.roles = {"ROLE_ADMIN", "ROLE_USER"}
        student = UserAccount(
            username="student",
            display_name="Demo Student",
            password_hash=hash_password(settings.demo_student_password),
        )
        student.roles = {"ROLE_USER"}
        db.add_all([admin, student])
        db.commit()

    service = KnowledgeService(db, get_settings())
    root = Path(__file__).resolve().parents[1]
    for file in sorted((root / "knowledge").glob("*.md")):
        service.ensure_source(file.name, file.read_text(encoding="utf-8"))
