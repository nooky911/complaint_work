from sqlalchemy import select, func, String, or_
from sqlalchemy.ext.asyncio import AsyncSession

from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.schemas.cases import CaseList
from myapp.loco.schemas.filters import CaseFilterParams
from myapp.database.query_builders.query_case_builders import (
    display_numbers_stmt,
    numbered_cases,
)
from myapp.database.query_builders.case_control_queries import controlled_by
from myapp.loco.query_builders import build_filtered_case_stmt
from myapp.services.case_status_service import CaseStatusService
from myapp.services.personal_account.task_notifications import case_task_counts_column


class CaseFilterService:
    """Сервис для фильтрации и нумерации локомотивных случаев"""

    @staticmethod
    async def get_display_numbers(
        session: AsyncSession, search: str = "", limit: int = 50
    ) -> list[int]:
        statement = display_numbers_stmt("loco", search, limit)
        return list((await session.scalars(statement)).all())

    @staticmethod
    async def filter_cases(
        session: AsyncSession, params: CaseFilterParams, user_id: int
    ) -> dict:  # Меняем возвращаемый тип на dict
        """Основной метод фильтрации случаев с подсчетом total_count"""

        # Получить базовый запрос с фильтрами
        base_stmt = build_filtered_case_stmt(params, user_id=user_id)

        numbered_cte = numbered_cases("loco")
        stmt = base_stmt.outerjoin(
            numbered_cte, numbered_cte.c["id"] == RepairCaseEquipment.id
        )
        # Поиск при импорте файлов — до LIMIT/OFFSET, по номеру в интерфейсе
        term = params.link_search.strip()
        if term:
            stmt = stmt.where(or_(
                numbered_cte.c.display_number.cast(String).contains(term, autoescape=True),
                RepairCaseEquipment.locomotive_number.icontains(term, autoescape=True),
            ))
        count_base = stmt if term else base_stmt
        count_stmt = select(func.count()).select_from(count_base.subquery())
        total_result = await session.execute(count_stmt)
        total_count = total_result.scalar_one()

        stmt = stmt.add_columns(
            numbered_cte.c.display_number,
            case_task_counts_column(user_id),
            controlled_by(user_id).label("on_control"),
        )

        stmt = stmt.order_by(None)
        if params.sort_order == "asc":
            stmt = stmt.order_by(RepairCaseEquipment.id.asc())
        else:
            stmt = stmt.order_by(RepairCaseEquipment.id.desc())

        # Пагинация
        stmt = stmt.offset(params.skip).limit(params.limit)

        result = await session.execute(stmt)
        # Счётчики JSONB не хешируются; уникальность списка определяется ID случая
        rows = result.unique(lambda result_row: result_row[0].id).all()

        cases = []
        for row in rows:
            case_obj = row[0]
            status_value = row[1]
            display_number = row[2]

            CaseStatusService.enrich_case_with_status_and_creator(
                case_obj, status_value
            )
            case_obj.display_number = display_number
            case_obj.task_counts = row[3]
            case_obj.on_control = row.on_control
            cases.append(CaseList.model_validate(case_obj))

        return {"items": cases, "total": total_count}
