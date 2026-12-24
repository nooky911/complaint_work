from sqlalchemy import (
    JSON,
    String,
    Text,
    TIMESTAMP,
    text,
    Boolean,
    Integer,
    ForeignKey,
    CheckConstraint,
    and_,
)
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.dialects.postgresql import ENUM
from datetime import datetime

from myapp.database.base import Base


class CaseEditTeam(Base):
    """Постоянная команда редактирования локомотивных случаев"""

    __tablename__ = "case_edit_teams"
    __table_args__ = (
        CheckConstraint("direction = 'loco'", name="ck_case_edit_team_direction"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    direction: Mapped[str] = mapped_column(
        String(10), nullable=False, default="loco", server_default="loco"
    )


class Department(Base):
    """Подразделение из справочника пользователей"""

    __tablename__ = "departments"

    name: Mapped[str] = mapped_column(Text, primary_key=True)
    sector_kind: Mapped[str | None] = mapped_column(String(12))
    sector_names: Mapped[dict[str, str] | None] = mapped_column(JSON)
    parent_name: Mapped[str | None] = mapped_column(
        ForeignKey("departments.name", onupdate="CASCADE", ondelete="RESTRICT")
    )
    head_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", name="fk_department_head", ondelete="SET NULL", use_alter=True)
    )


# Модель пользователя
class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "(direction IN ('loco', 'train') AND (role != 'manager' OR NOT restricted_access)) OR "
            "(direction = 'both' AND role IN ('editor', 'superadmin', 'manager') AND NOT restricted_access)",
            name="ck_user_direction",
        ),
        CheckConstraint(
            "edit_team_id IS NULL OR "
            "(direction = 'loco' AND role = 'editor' AND NOT restricted_access)",
            name="ck_user_edit_team_membership",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    edit_team_id: Mapped[int | None] = mapped_column(
        ForeignKey("case_edit_teams.id", ondelete="RESTRICT"), index=True
    )
    auth_version: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("0"), default=0
    )
    can_manage_equipment: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    restricted_access: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    allowed_rc_names: Mapped[list[str]] = mapped_column(
        JSON, nullable=False, default=list, server_default=text("'[]'")
    )
    direction: Mapped[str] = mapped_column(
        String(10), nullable=False, default="loco", server_default="loco"
    )
    login: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    hashed_password: Mapped[str] = mapped_column(Text, nullable=False)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    position: Mapped[str | None] = mapped_column(Text, nullable=True)
    department: Mapped[str | None] = mapped_column(
        ForeignKey("departments.name", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=True,
    )
    organization_sector: Mapped[str | None] = mapped_column(String(5))
    work_phone: Mapped[str | None] = mapped_column(Text, nullable=True)
    email: Mapped[str | None] = mapped_column(Text, nullable=True)
    role: Mapped[str] = mapped_column(
        ENUM("viewer", "editor", "superadmin", "manager", name="user_role", create_type=False),
        server_default=text("'viewer'"),
        nullable=False,
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        server_default=text("true"),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True),
        server_default=text("now()"),
        nullable=False,
    )


def team_member_condition(user_model=User):
    """SQL-проверка действующего членства для прав доступа и уведомлений"""
    return and_(
        user_model.role == "editor",
        user_model.direction == "loco",
        user_model.is_active.is_(True),
        user_model.restricted_access.is_(False),
        user_model.edit_team_id.is_not(None),
    )


class UserEditPartner(Base):
    """Парный доступ в поездном разделе, пока он не переведён на команды"""

    __tablename__ = "user_edit_partners"
    __table_args__ = (
        CheckConstraint("user_a_id < user_b_id", name="ck_user_edit_partner_order"),
    )
    user_a_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    user_b_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
