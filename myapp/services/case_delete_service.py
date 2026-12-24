from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from myapp.constants.case_lock import is_case_lock_active
from myapp.database.query_builders.case_control_queries import (
    UNFINISHED_CASE_TASKS_MESSAGE,
    case_has_unfinished_tasks,
)
from myapp.database.transactional import transactional
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.services.case_events import notify_case_change
from myapp.services.case_lock_service import require_case_editor
from myapp.services.files.file_management_service import FileManagementService
from myapp.services.passports.passport_case_service import PassportCaseService


class CaseDeleteService:
    """Удаление случаев обоих направлений"""

    @staticmethod
    @transactional
    async def delete_case(
        session: AsyncSession,
        case_id: int,
        actor_id: int | None = None,
        direction: str | None = None,
        *,
        expected_revision: int | None = None,
    ) -> int:
        """Удаление случая со всеми его данными"""
        stmt = (
            select(RepairCaseEquipment)
            .where(RepairCaseEquipment.id == case_id)
            .with_for_update()
            .execution_options(populate_existing=True)
            .options(selectinload(RepairCaseEquipment.files))
        )
        result = await session.execute(stmt)
        case = result.scalar_one_or_none()

        if not case:
            return 1

        if direction is not None and case.direction != direction:
            raise HTTPException(404, "Случай не найден в этом разделе")
        actor = await require_case_editor(session, case, actor_id or case.user_id)
        if is_case_lock_active(case):
            raise HTTPException(423, "Случай открыт на редактирование. Завершите редактирование перед удалением.")
        if expected_revision is not None and case.revision != expected_revision:
            raise HTTPException(409, "Случай изменился. Обновите карточку перед удалением.")
        if await session.scalar(select(case_has_unfinished_tasks(case.id))):
            raise HTTPException(409, UNFINISHED_CASE_TASKS_MESSAGE)
        await PassportCaseService.delete_case(session, case, actor)

        if case.files:
            # Удаление разных случаев с общими файлами берёт блокировки в одном порядке.
            for file_rec in sorted(case.files, key=lambda item: (item.file_path, item.id)):
                await FileManagementService.delete_file(session, file_rec.id, notify=False)

        await session.delete(case)
        await notify_case_change(session, case.direction, case.regional_center_id)

        return 1
