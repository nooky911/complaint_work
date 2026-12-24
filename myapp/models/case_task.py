from datetime import date, datetime
from uuid import UUID
from sqlalchemy import BigInteger, Date, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint, Uuid, text
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from myapp.database.base import Base


class CaseTask(Base):
    """Задача по случаю для одного получателя"""

    __tablename__ = "case_tasks"
    __table_args__ = (
        UniqueConstraint(
            "author_id", "request_id", "recipient_id", name="uq_case_task_request"
        ),
        Index("ix_case_tasks_recipient_date", "recipient_id", "reminder_date"),
        Index("ix_case_tasks_case_id", "case_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    case_id: Mapped[int] = mapped_column(
        ForeignKey("repair_case_equipment.id", ondelete="CASCADE")
    )
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    recipient_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE")
    )
    request_id: Mapped[UUID] = mapped_column(Uuid)
    message: Mapped[str] = mapped_column(Text)
    reminder_date: Mapped[date] = mapped_column(Date)
    created_on: Mapped[date | None] = mapped_column(
        Date, server_default=text("(transaction_timestamp() AT TIME ZONE 'Asia/Yekaterinburg')::date")
    )
    created_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), server_default=text("date_trunc('minute', transaction_timestamp())")
    )
    task_number: Mapped[int | None] = mapped_column(BigInteger)
    kind: Mapped[str] = mapped_column(String(8))
    reminder_delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reminder_read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    completion_message: Mapped[str | None] = mapped_column(Text)
    in_progress_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    revision: Mapped[int] = mapped_column(default=1, server_default=text("1"))
    claim_token: Mapped[UUID | None] = mapped_column(Uuid)
    claim_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    review_state: Mapped[str | None] = mapped_column(String(16))
    workflow_history: Mapped[list[dict] | None] = mapped_column(JSONB)

    observer_ids: Mapped[list[int]] = mapped_column(ARRAY(Integer), default=list, server_default=text("'{}'::integer[]"))


class TaskCenterHidden(Base):
    """Личные отметки о скрытии завершённых записей из центра задач"""

    __tablename__ = "task_center_hidden"
    __table_args__ = (Index("ix_task_center_hidden_task_id", "task_id"),)

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("case_tasks.id", ondelete="CASCADE"), primary_key=True)
