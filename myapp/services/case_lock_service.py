from collections.abc import Awaitable, Callable
from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from myapp.constants.case_lock import is_case_lock_active
from myapp.database.transactional import transactional
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.user import User
from myapp.services.user_access_service import UserAccessService


class CaseLockService:
    """Общая блокировка редактирования локомотивных и поездных случаев"""

    @staticmethod
    def owns_lease(case, user_id, lease_token: UUID | None) -> bool:
        """Токен привязан к одному открытию формы, а не ко всей сессии сотрудника"""
        return (
            case.locked_by_id == user_id
            and getattr(case, "lock_token", None) == lease_token
        )

    @staticmethod
    def can_save(case, user_id, lease_token: UUID | None) -> bool:
        """Отдельная запись без аренды разрешена только при свободной карточке"""
        if not is_case_lock_active(case):
            return lease_token is None
        return CaseLockService.owns_lease(case, user_id, lease_token)

    @staticmethod
    def validate_save(
        case: RepairCaseEquipment,
        user_id: int | None,
        lease_token: UUID | None,
        expected_revision: int | None,
        *,
        allow_missing_revision: bool = False,
    ) -> None:
        """Проверяет версию и аренду на уже заблокированной строке случая"""
        if (
            expected_revision is not None or not allow_missing_revision
        ) and expected_revision != case.revision:
            raise HTTPException(
                409, "Случай изменён другим пользователем. Обновите карточку."
            )
        if not CaseLockService.can_save(case, user_id, lease_token):
            raise HTTPException(
                423, "Блокировка редактирования потеряна. Обновите карточку."
            )

    @staticmethod
    def clear(case) -> None:
        """Освобождает аренду при отмене или в транзакции успешной записи"""
        case.locked_by_id = None
        case.locked_at = None
        case.lock_token = None

    @staticmethod
    @transactional
    async def lock_case(
        session: AsyncSession,
        case_id: int,
        user_id: int,
        *,
        lease_token: UUID | None = None,
        load_case: Callable[[AsyncSession, int], Awaitable[RepairCaseEquipment | None]] | None = None,
    ) -> RepairCaseEquipment | None:
        """Попытка заблокировать случай для редактирования"""
        stmt = (
            select(RepairCaseEquipment)
            .where(RepairCaseEquipment.id == case_id)
            .options(selectinload(RepairCaseEquipment.locked_by))
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        result = await session.execute(stmt)
        case = result.scalar_one_or_none()

        if not case:
            raise ValueError("Случай не найден")

        if case.direction == "loco":
            await require_case_editor(session, case, user_id)
        now = datetime.now(timezone.utc)

        if is_case_lock_active(case, now):
            if case.locked_by_id != user_id:
                raise ValueError(
                    case.locked_by.full_name if case.locked_by else "Другой пользователь"
                )
            if not CaseLockService.owns_lease(case, user_id, lease_token):
                raise ValueError("Случай уже открыт на редактирование в другой вкладке")

        # Установка или обновление блокировки
        case.locked_by_id = user_id
        case.lock_token = lease_token
        case.locked_at = now
        await session.flush()

        return await load_case(session, case.id) if load_case else case

    @staticmethod
    @transactional
    async def heartbeat_case(
        session: AsyncSession, case_id: int, user_id: int, *, lease_token: UUID | None = None
    ):
        """Продлевает свою блокировку, но никогда не захватывает чужую или снятую"""
        case = await session.scalar(
            select(RepairCaseEquipment)
            .where(RepairCaseEquipment.id == case_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        now = datetime.now(timezone.utc)
        if (
            case is None
            or not is_case_lock_active(case, now)
            or not CaseLockService.owns_lease(case, user_id, lease_token)
        ):
            raise ValueError("Блокировка редактирования больше не принадлежит вам")
        if case.direction == "loco":
            await require_case_editor(session, case, user_id)
        case.locked_at = now
        await session.flush()
        return {"lock_expires_at": case.lock_expires_at}

    @staticmethod
    @transactional
    async def unlock_case(
        session: AsyncSession, case_id: int, user_id: int, *, lease_token: UUID | None = None
    ) -> bool:
        """Снятие блокировки со случая"""
        case = await session.scalar(
            select(RepairCaseEquipment)
            .where(RepairCaseEquipment.id == case_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if not case:
            return False

        # Повторное снятие безопасно; чужую блокировку не трогаем
        if case.locked_by_id is None:
            return True
        if not CaseLockService.owns_lease(case, user_id, lease_token):
            return False
        CaseLockService.clear(case)
        await session.flush()
        return True


async def require_case_editor(session, case, actor_id: int) -> User:
    """Повторно проверяет права по актуальному владельцу после FOR UPDATE"""
    actor = await session.get(User, actor_id, populate_existing=True)
    if (
        not actor
        or not actor.is_active
        or actor.restricted_access
        or not await UserAccessService.can_edit_scoped_case(session, actor, case)
    ):
        raise HTTPException(403, "Недостаточно прав для изменения случая")
    return actor


async def lock_case_for_change(session, case_id):
    """Блокирует строку случая и проверяет активную аренду редактора"""
    case = await session.scalar(
        select(RepairCaseEquipment)
        .where(RepairCaseEquipment.id == case_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if case is None:
        raise HTTPException(404, "Случай не найден")
    actor_id = session.info.get("actor_id")
    if actor_id is not None:
        await require_case_editor(session, case, actor_id)
        if is_case_lock_active(case) and case.locked_by_id != actor_id:
            raise HTTPException(423, "Случай редактирует другой пользователь")
    return case
