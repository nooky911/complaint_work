from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert

from myapp.database.query_builders.case_control_queries import control_direction_allowed, controlled_by
from myapp.database.transactional import transactional
from myapp.models.case_control import CaseControl
from myapp.models.repair_case_equipment import RepairCaseEquipment as Case
from myapp.models.user import User
from myapp.services.case_events import notify_case_change
from myapp.services.restricted_view_service import query_for


async def list_controlled_cases(session, user: User, direction: str | None = None) -> list[int]:
    """Возвращает только собственные отметки по доступным случаям"""
    if user.restricted_access:
        stmt, _ = query_for(user)
        stmt = stmt.with_only_columns(Case.id, maintain_column_froms=True)
    else:
        stmt = select(Case.id)
    if direction:
        stmt = stmt.where(Case.direction == direction)
    return list((await session.scalars(stmt.where(controlled_by(user.id)))).all())


async def _require_visible_restricted_case(session, user: User, case_id: int) -> None:
    if user.restricted_access:
        stmt, _ = query_for(user)
        if (await session.execute(stmt.where(Case.id == case_id))).first() is None:
            raise HTTPException(404, "Случай не найден")


async def require_visible_notes_case(session, user: User, case_id: int) -> None:
    """Проверяет направление и доступность случая по РЦ для личных заметок"""
    await _require_visible_restricted_case(session, user, case_id)
    await require_case_control_scope(session, user.id, case_id)


@transactional
async def set_visible_case_control(session, user: User, case_id: int, enabled: bool) -> None:
    """Обновляет отметку доступного случая и сбрасывает опции после записи"""
    await _require_visible_restricted_case(session, user, case_id)
    if await set_case_control(session, user.id, case_id, enabled):
        case = await session.get(Case, case_id)
        if case is not None:
            await notify_case_change(session, case.direction, case.regional_center_id)


async def require_case_control_scope(session, user_id: int, case_id: int) -> None:
    """Проверяет право на личные заметки в направлении случая"""
    allowed = await session.scalar(
        select(Case.id)
        .join(User, User.id == user_id)
        .where(Case.id == case_id, User.is_active, control_direction_allowed())
    )
    if allowed is None:
        raise HTTPException(403, "Контроль доступен только в своём направлении")


async def set_case_control(session, user_id: int, case_id: int, enabled: bool | None) -> bool:
    """Сохраняет собственную отметку и сообщает, изменилось ли её состояние"""
    if enabled is None:
        return False
    await require_case_control_scope(session, user_id, case_id)
    if enabled:
        stmt = insert(CaseControl).values(user_id=user_id, case_id=case_id)
        stmt = stmt.on_conflict_do_nothing(index_elements=["user_id", "case_id"])
    else:
        stmt = delete(CaseControl).where(
            CaseControl.user_id == user_id, CaseControl.case_id == case_id
        )
    result = await session.execute(stmt)
    return result.rowcount > 0
