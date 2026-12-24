import asyncio
from typing import Any
from sqlalchemy import Date, and_, distinct, func, literal, or_, select, union_all

from myapp.database.base import async_session_maker
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.warranty_work import WarrantyWork
from myapp.models.user import User
from myapp.models.waybill_docs import WaybillDoc
from myapp.loco.schemas.filters import CaseFilterParams, CompactFilterOptionsResponse, FilterOptionsResponse
from myapp.services import CaseValidationError
from myapp.loco.query_builders import (
    build_repair_case_conditions,
    case_display_editor_id,
    build_warranty_work_conditions,
    build_waybill_doc_conditions,
    FILTER_TASK_CONFIGS,
)
from myapp.services.cache_service import cached
from myapp.database.query_builders.expressions import build_status_subquery
from myapp.database.query_builders.case_control_queries import task_status_options_stmt
from myapp.constants.filter_constants import DB_SEMAPHORE_LIMIT
from myapp.utils.filters_utils import (
    process_query_results,
    get_distinct_case_values,
    get_used_items_with_base_join,
    get_used_items_with_intermediate_join,
)


SUGGESTION_CONFIGS = {
    config["search_field"]: config for config in FILTER_TASK_CONFIGS if "search_field" in config
}
SUGGESTION_LIMIT = 20


def _filter_option_conditions(params, user_id):
    return (
        build_repair_case_conditions(params, user_id)
        + build_warranty_work_conditions(params)
        + build_waybill_doc_conditions(params)
    )


class FilterOptionsService:
    """Сервис для получения опций фильтров"""

    _db_semaphore = asyncio.Semaphore(DB_SEMAPHORE_LIMIT)

    @staticmethod
    @cached(ttl_seconds=600)
    async def get_filter_options(*, compact: bool = False) -> FilterOptionsResponse:
        return await FilterOptionsService._get_filter_options(CaseFilterParams(), compact=compact)

    @staticmethod
    @cached()
    async def get_dynamic_filter_options_optimized(
        params: CaseFilterParams, user_id: int | None = None, *, compact: bool = False,
    ) -> FilterOptionsResponse:
        """Получает опции фильтров с учетом уже выбранных значений"""
        return await FilterOptionsService._get_filter_options(params, user_id, compact=compact)

    @staticmethod
    async def _get_filter_options(
        params: CaseFilterParams, user_id: int | None = None, *, compact: bool = False,
    ) -> FilterOptionsResponse:
        conditions = _filter_option_conditions(params, user_id)

        tasks = [
            {
                "name": config["name"],
                "func": getattr(FilterOptionsService, config["func"]),
                "args": [*config["args"], conditions],
            }
            for config in FILTER_TASK_CONFIGS
            if not compact or ("search_field" not in config and not config.get("legacy_only"))
        ]
        if params.task_kind and user_id is not None:
            tasks.append({
                "name": "task_statuses",
                "func": FilterOptionsService._get_task_statuses,
                "args": [params, user_id],
            })
        if compact:
            tasks.append({
                "name": "responsible_users",
                "func": FilterOptionsService._get_used_items_with_case_join,
                "args": [
                    User, RepairCaseEquipment.user_id, func.coalesce(User.full_name, User.login),
                    _filter_option_conditions(params.model_copy(update={"user_id": []}), user_id),
                ],
            })
            selected = {
                field: getattr(params, field) for field, config in SUGGESTION_CONFIGS.items()
                if config["func"] == "_get_used_items_with_case_join" and getattr(params, field)
            }
            if selected:
                tasks.append({
                    "name": "selected_labels",
                    "func": FilterOptionsService._get_selected_labels,
                    "args": [selected],
                })
        results = await FilterOptionsService._execute_parallel_tasks_optimized(
            async_session_maker, tasks
        )
        data = dict(results)
        if compact:
            data.setdefault("task_statuses", [])
            return CompactFilterOptionsResponse(**data)
        return FilterOptionsResponse(**data)

    @staticmethod
    async def get_suggestions(session, field, q, params, user_id):
        """Подбирает только значения одного фильтра по текущему черновику"""
        config = SUGGESTION_CONFIGS.get(field)
        if config is None:
            raise CaseValidationError("field", "Для этого фильтра поиск недоступен")

        catalog_join = None
        if config["func"] == "_get_used_items_with_case_join":
            catalog, case_column, label = config["args"]
            value = catalog.id
            catalog_join = (catalog, case_column == catalog.id)
        else:
            (value,) = config["args"]
            label = value
        is_date = isinstance(value.type, Date)
        if is_date:
            label = func.to_char(value, "DD.MM.YYYY")
            value = func.to_char(value, "YYYY-MM-DD")
        contains = label.icontains(q, autoescape=True)
        if is_date:
            contains = or_(contains, value.icontains(q, autoescape=True))

        order = (value.desc(),) if is_date else (label, value)
        stmt = (
            select(value.label("value"), label.label("label"))
            .select_from(RepairCaseEquipment)
            .outerjoin(WarrantyWork, WarrantyWork.case_id == RepairCaseEquipment.id)
            .outerjoin(WaybillDoc, WaybillDoc.case_id == RepairCaseEquipment.id)
            .where(*_filter_option_conditions(params, user_id), contains)
            .distinct()
            .order_by(*order)
            .limit(SUGGESTION_LIMIT)
        )
        if catalog_join is not None:
            stmt = stmt.join(*catalog_join)
        async with FilterOptionsService._db_semaphore:
            rows = await session.execute(stmt)
        return [{"value": row.value, "label": row.label} for row in rows.all()]

    @staticmethod
    async def _get_selected_labels(session, selected):
        """Восстанавливает подписи выбранных ID без полной выгрузки справочников"""
        queries = []
        for field, ids in selected.items():
            catalog, case_column, label = SUGGESTION_CONFIGS[field]["args"]
            used_in_loco = select(1).where(
                RepairCaseEquipment.direction == "loco", case_column == catalog.id,
            ).exists()
            queries.append(
                select(literal(field).label("field"), catalog.id.label("value"), label.label("label"))
                .where(catalog.id.in_(ids), used_in_loco)
            )
        result = await session.execute(union_all(*queries).order_by("field", "label", "value"))
        found = {}
        for row in result.all():
            found.setdefault(row.field, []).append({"value": row.value, "label": row.label})
        return found

    @staticmethod
    async def _execute_parallel_tasks_optimized(session_factory, task_configs):
        """Запускает все задачи сразу, но их количество ограничивается глобальным семафором"""

        async def run_task(config):
            async with session_factory() as session:
                all_args = [session] + config["args"]
                return await FilterOptionsService._execute_with_semaphore(
                    config["func"],
                    all_args,
                    config.get("kwargs", {}),
                    operation_name=config["name"],
                )

        tasks = [run_task(cfg) for cfg in task_configs]
        return await asyncio.gather(*tasks)

    @staticmethod
    async def _execute_with_semaphore(operation, args, kwargs, operation_name: str):
        """Выполняет функцию только после получения разрешения от семафора"""
        async with FilterOptionsService._db_semaphore:
            result = await operation(*args, **kwargs)
            return operation_name, result

    @staticmethod
    async def _get_used_items_with_case_join(
        session,
        model,
        fk_column,
        name_column,
        filtered_conditions=None,
    ):
        """Получить используемые элементы справочника с JOIN к RepairCaseEquipment"""
        return await get_used_items_with_base_join(
            session,
            model,
            fk_column,
            name_column,
            RepairCaseEquipment,
            filtered_conditions,
        )

    @staticmethod
    async def _get_used_items_from_warranty(
        session,
        model,
        fk_column,
        name_column,
        filtered_conditions=None,
    ):
        """Получить используемые элементы справочника из WarrantyWork с JOIN к RepairCaseEquipment"""
        return await get_used_items_with_intermediate_join(
            session,
            model,
            fk_column,
            name_column,
            WarrantyWork,
            WarrantyWork.case_id,
            RepairCaseEquipment,
            filtered_conditions,
        )

    @staticmethod
    async def _get_used_items_from_waybill(
        session,
        model,
        fk_column,
        name_column,
        filtered_conditions=None,
    ):
        """Получить используемые способы доставки из справочника через WaybillDoc"""
        return await get_used_items_with_intermediate_join(
            session,
            model,
            fk_column,
            name_column,
            WaybillDoc,
            WaybillDoc.case_id,
            RepairCaseEquipment,
            filtered_conditions,
        )

    @staticmethod
    async def _get_distinct_column_options(session, column, conditions):
        return await get_distinct_case_values(session, column, conditions)

    @staticmethod
    async def _get_case_editors(session, conditions):
        # Имена уволившихся сотрудников не пропадают из списка; берём исторические
        # снимки ФИО, если живой справочник переименован или удалён.
        model = RepairCaseEquipment
        editor_id = case_display_editor_id()
        name = func.coalesce(
            model.last_edited_by_name, model.created_by_name, User.full_name, User.login
        )
        stmt = (
            select(editor_id.label("id"), func.min(name).label("name"))
            .select_from(model)
            .join(User, User.id == editor_id)
            .outerjoin(WarrantyWork, WarrantyWork.case_id == model.id)
            .outerjoin(WaybillDoc, WaybillDoc.case_id == model.id)
            .where(and_(*conditions))
            .group_by(editor_id)
            .order_by("name", "id")
        )
        return [dict(id=row.id, name=row.name) for row in (await session.execute(stmt)).all()]

    @staticmethod
    async def _get_task_statuses(session, params, user_id: int):
        # Вид и получатель применяются к самой задаче, а не к другой задаче её случая
        scoped_params = params.status_scope()
        case_ids = (
            select(RepairCaseEquipment.id)
            .outerjoin(WarrantyWork, RepairCaseEquipment.id == WarrantyWork.case_id)
            .outerjoin(WaybillDoc, RepairCaseEquipment.id == WaybillDoc.case_id)
            .where(*_filter_option_conditions(scoped_params, user_id))
            .correlate(None)
        )
        return list((await session.scalars(task_status_options_stmt(params, user_id, case_ids))).all())

    @staticmethod
    async def _get_distinct_statuses(session, conditions) -> list[Any]:
        """Получить уникальные вычисленные статусы из базы данных"""
        stmt = (
            select(distinct(build_status_subquery()))
            .select_from(RepairCaseEquipment)
            .outerjoin(WarrantyWork, RepairCaseEquipment.id == WarrantyWork.case_id)
            .outerjoin(WaybillDoc, RepairCaseEquipment.id == WaybillDoc.case_id)
            .where(and_(*conditions))
        )
        return process_query_results(await session.execute(stmt))
