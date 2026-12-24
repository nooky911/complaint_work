from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import JSONB

from myapp.database.query_builders.case_control_queries import current_performer, visible_task_case_ids
from myapp.models.case_task import CaseTask
from myapp.models.repair_case_equipment import RepairCaseEquipment as Case
from myapp.models.user import User


def _for_recipient(stmt, user: User):
    """Ограничивает задачи получателем и доступными ему случаями"""
    performer = current_performer()
    stmt = stmt.where(
        CaseTask.recipient_id == user.id,
        CaseTask.completed_at.is_(None),
        CaseTask.review_state.is_distinct_from("terminated"),
        CaseTask.reminder_read_at.is_(None),
        or_(performer.is_(None), performer == user.id),
    )
    return _visible_cases(stmt, user.id)


def _visible_cases(stmt, user_id: int):
    """Проверяет текущее направление и РЦ, даже если доступ изменился после назначения"""
    return stmt.where(CaseTask.case_id.in_(visible_task_case_ids(user_id)))


async def task_count(session, user: User) -> int:
    """Считает назначенные пользователю задачи и личные напоминания"""
    stmt = _for_recipient(select(func.count()).select_from(CaseTask), user)
    return await session.scalar(stmt)


def _active_task_counts_query(user_id: int, *, for_case: bool = False):
    """Одни правила для списка и совместимого отдельного API счётчиков"""
    incoming = func.count().filter(CaseTask.recipient_id == user_id)
    outgoing = func.count(CaseTask.request_id.distinct()).filter(CaseTask.author_id == user_id)
    if for_case:
        stmt = select(
            func.jsonb_build_object("incoming", incoming, "outgoing", outgoing, type_=JSONB)
        )
    else:
        stmt = select(CaseTask.case_id, incoming.label("incoming"), outgoing.label("outgoing"))
    return _visible_cases(
        stmt.where(
            CaseTask.kind == "task",
            CaseTask.completed_at.is_(None),
            CaseTask.review_state.is_distinct_from("terminated"),
            or_(CaseTask.author_id == user_id, CaseTask.recipient_id == user_id),
        ),
        user_id,
    )


def case_task_counts_column(user_id: int):
    """Выбирает счётчики для одной строки из списка прямо в запросе страницы"""
    return (
        _active_task_counts_query(user_id, for_case=True)
        .where(CaseTask.case_id == Case.id)
        .correlate(Case)
        .scalar_subquery()
        .label("task_counts")
    )


async def case_task_counts(session, user: User, case_ids: list[int]):
    """Возвращает счётчики для явно переданных видимых случаев"""
    stmt = (
        _active_task_counts_query(user.id)
        .where(CaseTask.case_id.in_(case_ids))
        .group_by(CaseTask.case_id)
    )
    return {
        row.case_id: {"incoming": row.incoming, "outgoing": row.outgoing}
        for row in (await session.execute(stmt)).all()
    }
