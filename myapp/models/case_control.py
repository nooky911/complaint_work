from sqlalchemy import ForeignKey, Index
from sqlalchemy.orm import Mapped, mapped_column

from myapp.database.base import Base


class CaseControl(Base):
    """Личная отметка о контроле случая"""

    __tablename__ = "case_control"
    __table_args__ = (Index("ix_case_control_case_id", "case_id"),)

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    case_id: Mapped[int] = mapped_column(
        ForeignKey("repair_case_equipment.id", ondelete="CASCADE"), primary_key=True
    )
