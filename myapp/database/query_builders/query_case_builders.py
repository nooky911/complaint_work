from sqlalchemy import String, func, select
from sqlalchemy.orm import aliased, joinedload
from sqlalchemy.sql.selectable import CTE

from myapp.loco.models.equipment import Equipment
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.waybill_docs import WaybillDoc
from myapp.models.warranty_work import WarrantyWork


def numbered_cases(direction: str | None = None) -> CTE:
    """Нумерует случаи по ID внутри направления до фильтров, прав и пагинации"""
    row_number = func.row_number()
    if direction is None:
        number = row_number.over(
            partition_by=RepairCaseEquipment.direction, order_by=RepairCaseEquipment.id
        )
    else:
        number = row_number.over(order_by=RepairCaseEquipment.id)
    stmt = select(RepairCaseEquipment.id, number.label("display_number"))
    if direction is not None:
        stmt = stmt.where(RepairCaseEquipment.direction == direction)
    return stmt.cte()


def case_display_number():
    """Вычисляет тот же номер для отдельной строки случая без полного списка"""
    candidate = aliased(RepairCaseEquipment)
    return (
        select(func.count())
        .where(
            candidate.direction == RepairCaseEquipment.direction,
            candidate.id <= RepairCaseEquipment.id,
        )
        .correlate(RepairCaseEquipment)
        .scalar_subquery()
    )


def display_numbers_stmt(direction: str, search: str, limit: int):
    """Показывает последние номера или первые совпадения по началу номера"""
    number = numbered_cases(direction).c.display_number
    stmt = select(number)
    if search:
        stmt = stmt.where(number.cast(String).startswith(search, autoescape=True))
    return stmt.order_by(number.asc() if search else number.desc()).limit(limit)


def load_list_relations():
    """Связи для загрузки полных данных с БД"""
    return [
        joinedload(RepairCaseEquipment.regional_center),
        joinedload(RepairCaseEquipment.locomotive_model),
        joinedload(RepairCaseEquipment.component_equipment).joinedload(
            Equipment.parent
        ),
        joinedload(RepairCaseEquipment.element_equipment).joinedload(Equipment.parent),
        joinedload(RepairCaseEquipment.malfunction),
        joinedload(RepairCaseEquipment.new_component_equipment).joinedload(
            Equipment.parent
        ),
        joinedload(RepairCaseEquipment.new_element_equipment).joinedload(
            Equipment.parent
        ),
        joinedload(RepairCaseEquipment.repair_type),
        joinedload(RepairCaseEquipment.supplier),
        joinedload(RepairCaseEquipment.user),
        joinedload(RepairCaseEquipment.warranty_work).joinedload(
            WarrantyWork.notification_summary
        ),
        joinedload(RepairCaseEquipment.warranty_work).joinedload(
            WarrantyWork.response_summary
        ),
        joinedload(RepairCaseEquipment.warranty_work).joinedload(
            WarrantyWork.decision_summary
        ),
        joinedload(RepairCaseEquipment.warranty_work).joinedload(
            WarrantyWork.research_status
        ),
        joinedload(RepairCaseEquipment.warranty_work).joinedload(
            WarrantyWork.investigation_reason
        ),
        joinedload(RepairCaseEquipment.waybill_doc).joinedload(
            WaybillDoc.to_supplier_provider
        ),
        joinedload(RepairCaseEquipment.waybill_doc).joinedload(
            WaybillDoc.from_supplier_provider
        ),
    ]


def load_detail_relations():
    """Полный набор связей для детального просмотра"""
    relations = load_list_relations()

    relations.extend(
        [
            joinedload(RepairCaseEquipment.fault_discovered_at),
            joinedload(RepairCaseEquipment.performed_by),
            joinedload(RepairCaseEquipment.equipment_owner),
            joinedload(RepairCaseEquipment.destination),
            joinedload(RepairCaseEquipment.locked_by),
        ]
    )
    return relations


def load_warranty_relations():
    """Связи для загрузки данных рекламационной работы"""
    return [
        joinedload(WarrantyWork.notification_summary),
        joinedload(WarrantyWork.response_summary),
        joinedload(WarrantyWork.decision_summary),
        joinedload(WarrantyWork.research_status),
        joinedload(WarrantyWork.investigation_reason),
    ]


def load_waybill_relations():
    """Связи для загрузки данных ТТН"""
    return [
        joinedload(WaybillDoc.to_supplier_provider),
        joinedload(WaybillDoc.from_supplier_provider),
    ]
