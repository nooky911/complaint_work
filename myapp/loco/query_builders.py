from sqlalchemy import select, and_, case, false, or_
from sqlalchemy.sql import expression

from myapp.database.query_builders.case_control_queries import controlled_by, task_filter_conditions
from myapp.database.query_builders.filter_conditions import apply_filter_conditions
from myapp.database.query_builders.profile_case_queries import (
    case_stat_condition, my_case_responsibility_condition,
)
from myapp.database.query_builders.query_case_builders import load_detail_relations
from myapp.models.waybill_docs import WaybillDoc
from myapp.models.user import User, team_member_condition
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.warranty_work import WarrantyWork
from myapp.loco.schemas.filters import CaseFilterParams
from myapp.models import (
    RegionalCenter,
    LocomotiveModel,
    Supplier,
    EquipmentOwner,
    RepairPerformer,
    DestinationType,
    FaultDiscoveryPlace,
    RepairType,
    Equipment,
    Malfunction,
    NotificationSummary,
    ResponseSummary,
    DecisionSummary,
    ResearchStatus,
    InvestigationReason,
    ShippingProvider,
)
from myapp.database.query_builders.expressions import build_status_subquery


def case_display_editor_id():
    """Идентификатор на плашке списка: редактор, затем создатель, затем legacy-владелец"""
    model = RepairCaseEquipment
    return case(
        (or_(model.last_edited_at.is_not(None), model.last_edited_by_id.is_not(None),
             model.last_edited_by_name.is_not(None)), model.last_edited_by_id),
        (or_(model.created_by_id.is_not(None), model.created_by_name.is_not(None)), model.created_by_id),
        else_=model.user_id,
    )


def build_repair_case_conditions(
    params: CaseFilterParams, user_id: int | None = None,
) -> list[expression.ColumnElement]:
    """Условия фильтрации для случая неисправности"""
    conditions = [RepairCaseEquipment.direction == "loco"]
    if params.case_stat:
        conditions.append(case_stat_condition(RepairCaseEquipment.id, params.case_stat))
    if params.on_control:
        conditions.append(controlled_by(user_id))
    if params.my_team_only:
        viewer_team = select(User.edit_team_id).where(
            User.id == user_id,
            team_member_condition(),
        ).correlate(None).scalar_subquery()
        conditions.append(RepairCaseEquipment.edit_team_id == viewer_team if user_id else false())
    if params.last_editor_id:
        conditions.append(case_display_editor_id().in_(params.last_editor_id))
    if params.profile_owners is not None:
        conditions.append(or_(
            and_(
                RepairCaseEquipment.edit_team_id.is_(None),
                RepairCaseEquipment.user_id.in_(params.profile_owners),
            ),
            RepairCaseEquipment.edit_team_id.in_(params.profile_teams or []),
        ))
    if params.my_responsibility:
        conditions.append(my_case_responsibility_condition(user_id))
    conditions.extend(task_filter_conditions(params, user_id))

    if params.case_id is not None:
        conditions.append(RepairCaseEquipment.id == params.case_id)

    if params.display_number is not None:
        # Общая нумерация по ID до любых фильтров, как ROW_NUMBER в списке
        numbered_case_id = (
            select(RepairCaseEquipment.id)
            .where(RepairCaseEquipment.direction == "loco")
            .order_by(RepairCaseEquipment.id)
            .offset(params.display_number - 1)
            .limit(1)
            .correlate(None)
            .scalar_subquery()
        )
        conditions.append(RepairCaseEquipment.id == numbered_case_id)

    # 1. Даты
    if params.date_from:
        conditions.append(RepairCaseEquipment.fault_date >= params.date_from)
    if params.date_to:
        conditions.append(RepairCaseEquipment.fault_date <= params.date_to)

    # 2. Маппинг всех полей RepairCase
    repair_fields = [
        (params.regional_center_id, RepairCaseEquipment.regional_center_id),
        (params.locomotive_model_id, RepairCaseEquipment.locomotive_model_id),
        (params.component_equipment_id, RepairCaseEquipment.component_equipment_id),
        (params.element_equipment_id, RepairCaseEquipment.element_equipment_id),
        (params.malfunction_id, RepairCaseEquipment.malfunction_id),
        (params.repair_type_id, RepairCaseEquipment.repair_type_id),
        (params.supplier_id, RepairCaseEquipment.supplier_id),
        (params.equipment_owner_id, RepairCaseEquipment.equipment_owner_id),
        (params.performed_by_id, RepairCaseEquipment.performed_by_id),
        (params.destination_id, RepairCaseEquipment.destination_id),
        (params.user_id, RepairCaseEquipment.user_id),
        (params.locomotive_number, RepairCaseEquipment.locomotive_number),
        (
            params.component_serial_number_old,
            RepairCaseEquipment.component_serial_number_old,
        ),
        (
            params.element_serial_number_old,
            RepairCaseEquipment.element_serial_number_old,
        ),
        (
            params.component_serial_number_new,
            RepairCaseEquipment.component_serial_number_new,
        ),
        (
            params.element_serial_number_new,
            RepairCaseEquipment.element_serial_number_new,
        ),
        (
            params.new_component_equipment_id,
            RepairCaseEquipment.new_component_equipment_id,
        ),
        (
            params.new_element_equipment_id,
            RepairCaseEquipment.new_element_equipment_id,
        ),
        (params.notes, RepairCaseEquipment.notes),
    ]

    apply_filter_conditions(conditions, repair_fields, params.empty_fields)

    # 3. Специфические поля
    if params.section_mask is not None and params.section_mask != 0:
        conditions.append(RepairCaseEquipment.section_mask == params.section_mask)

    if params.status:
        clean_statuses = [s for s in params.status if s]
        if clean_statuses:
            status_subquery = build_status_subquery()
            conditions.append(status_subquery.in_(clean_statuses))

    return conditions


def build_warranty_work_conditions(
    params: CaseFilterParams,
) -> list[expression.ColumnElement]:
    """Условия фильтрации для документов Рекламационной работы"""
    conditions = []

    warranty_fields = [
        (params.notification_number, WarrantyWork.notification_number),
        (params.re_notification_number, WarrantyWork.re_notification_number),
        (params.response_letter_number, WarrantyWork.response_letter_number),
        (params.claim_act_number, WarrantyWork.claim_act_number),
        (params.work_completion_act_number, WarrantyWork.work_completion_act_number),
        (params.notification_date, WarrantyWork.notification_date),
        (params.re_notification_date, WarrantyWork.re_notification_date),
        (params.response_letter_date, WarrantyWork.response_letter_date),
        (params.claim_act_date, WarrantyWork.claim_act_date),
        (params.work_completion_act_date, WarrantyWork.work_completion_act_date),
        (params.notification_summary_id, WarrantyWork.notification_summary_id),
        (params.response_summary_id, WarrantyWork.response_summary_id),
        (params.decision_summary_id, WarrantyWork.decision_summary_id),
        (params.research_document, WarrantyWork.research_document),
        (params.research_status_id, WarrantyWork.research_status_id),
        (params.investigation_reason_id, WarrantyWork.investigation_reason_id),
    ]

    apply_filter_conditions(conditions, warranty_fields, params.empty_fields)

    return conditions


def build_waybill_doc_conditions(
    params: CaseFilterParams,
) -> list[expression.ColumnElement]:
    """Условия фильтрации для документов ТТН"""
    conditions = []

    waybill_fields = [
        # Номера ТТН
        (params.ttn_replacement, WaybillDoc.ttn_replacement),
        (params.ttn_from_rc, WaybillDoc.ttn_from_rc),
        (params.ttn_to_supplier, WaybillDoc.ttn_to_supplier),
        (params.ttn_from_supplier, WaybillDoc.ttn_from_supplier),
        # Даты ТТН
        (params.ttn_replacement_date, WaybillDoc.ttn_replacement_date),
        (params.ttn_from_rc_date, WaybillDoc.ttn_from_rc_date),
        (params.ttn_to_supplier_date, WaybillDoc.ttn_to_supplier_date),
        (params.ttn_from_supplier_date, WaybillDoc.ttn_from_supplier_date),
        # Перевозчики (ID справочников)
        (params.to_supplier_provider_id, WaybillDoc.to_supplier_provider_id),
        (params.from_supplier_provider_id, WaybillDoc.from_supplier_provider_id),
    ]

    apply_filter_conditions(conditions, waybill_fields, params.empty_fields)

    return conditions


def build_filtered_case_stmt(params: CaseFilterParams, include_status: bool = True, user_id: int | None = None):
    """Сборка запроса для списка случаев и для экспорта"""

    if include_status:
        status_subquery = build_status_subquery()
        stmt = select(RepairCaseEquipment, status_subquery)
    else:
        stmt = select(RepairCaseEquipment)

    stmt = stmt.options(*load_detail_relations())

    stmt = stmt.outerjoin(RepairCaseEquipment.warranty_work)
    stmt = stmt.outerjoin(RepairCaseEquipment.waybill_doc)

    all_conditions = build_repair_case_conditions(params, user_id)
    all_conditions.extend(build_warranty_work_conditions(params))
    all_conditions.extend(build_waybill_doc_conditions(params))

    if all_conditions:
        stmt = stmt.where(and_(*all_conditions))

    stmt = stmt.order_by(RepairCaseEquipment.date_recorded.asc())

    return stmt


# Общая конфигурация начальных и динамических опций локомотивных фильтров
FILTER_TASK_CONFIGS = [
    # Номера локомотивов и серийные номера
    {
        "name": "locomotive_numbers",
        "search_field": "locomotive_number",
        "func": "_get_distinct_column_options",
        "args": [RepairCaseEquipment.locomotive_number],
    },
    {
        "name": "component_serial_numbers",
        "search_field": "component_serial_number_old",
        "func": "_get_distinct_column_options",
        "args": [RepairCaseEquipment.component_serial_number_old],
    },
    {
        "name": "element_serial_numbers",
        "search_field": "element_serial_number_old",
        "func": "_get_distinct_column_options",
        "args": [RepairCaseEquipment.element_serial_number_old],
    },
    {
        "name": "component_serial_numbers_new",
        "search_field": "component_serial_number_new",
        "func": "_get_distinct_column_options",
        "args": [RepairCaseEquipment.component_serial_number_new],
    },
    {
        "name": "element_serial_numbers_new",
        "search_field": "element_serial_number_new",
        "func": "_get_distinct_column_options",
        "args": [RepairCaseEquipment.element_serial_number_new],
    },
    # Справочники по локомотивным случаям
    {
        "name": "notes",
        "legacy_only": True,
        "func": "_get_distinct_column_options",
        "args": [RepairCaseEquipment.notes],
    },
    {
        "name": "users",
        "func": "_get_case_editors",
        "args": [],
    },
    {
        "name": "statuses",
        "func": "_get_distinct_statuses",
        "args": [],
    },
    {
        "name": "regional_centers",
        "func": "_get_used_items_with_case_join",
        "args": [
            RegionalCenter,
            RepairCaseEquipment.regional_center_id,
            RegionalCenter.regional_center_name,
        ],
    },
    {
        "name": "locomotive_models",
        "func": "_get_used_items_with_case_join",
        "args": [
            LocomotiveModel,
            RepairCaseEquipment.locomotive_model_id,
            LocomotiveModel.locomotive_model_name,
        ],
    },
    {
        "name": "suppliers",
        "search_field": "supplier_id",
        "func": "_get_used_items_with_case_join",
        "args": [
            Supplier,
            RepairCaseEquipment.supplier_id,
            Supplier.supplier_name,
        ],
    },
    {
        "name": "equipment_owners",
        "func": "_get_used_items_with_case_join",
        "args": [
            EquipmentOwner,
            RepairCaseEquipment.equipment_owner_id,
            EquipmentOwner.equipment_owners_name,
        ],
    },
    {
        "name": "performed_by",
        "func": "_get_used_items_with_case_join",
        "args": [
            RepairPerformer,
            RepairCaseEquipment.performed_by_id,
            RepairPerformer.repair_performers_name,
        ],
    },
    {
        "name": "destinations",
        "func": "_get_used_items_with_case_join",
        "args": [
            DestinationType,
            RepairCaseEquipment.destination_id,
            DestinationType.destination_types_name,
        ],
    },
    {
        "name": "fault_discovered_at",
        "legacy_only": True,
        "func": "_get_used_items_with_case_join",
        "args": [
            FaultDiscoveryPlace,
            RepairCaseEquipment.fault_discovered_at_id,
            FaultDiscoveryPlace.fault_discovery_places_name,
        ],
    },
    {
        "name": "repair_types",
        "func": "_get_used_items_with_case_join",
        "args": [
            RepairType,
            RepairCaseEquipment.repair_type_id,
            RepairType.repair_types_name,
        ],
    },
    # Оборудование и неисправности
    {
        "name": "components",
        "search_field": "component_equipment_id",
        "func": "_get_used_items_with_case_join",
        "args": [
            Equipment,
            RepairCaseEquipment.component_equipment_id,
            Equipment.equipment_name,
        ],
    },
    {
        "name": "elements",
        "search_field": "element_equipment_id",
        "func": "_get_used_items_with_case_join",
        "args": [
            Equipment,
            RepairCaseEquipment.element_equipment_id,
            Equipment.equipment_name,
        ],
    },
    {
        "name": "new_components",
        "search_field": "new_component_equipment_id",
        "func": "_get_used_items_with_case_join",
        "args": [
            Equipment,
            RepairCaseEquipment.new_component_equipment_id,
            Equipment.equipment_name,
        ],
    },
    {
        "name": "new_elements",
        "search_field": "new_element_equipment_id",
        "func": "_get_used_items_with_case_join",
        "args": [
            Equipment,
            RepairCaseEquipment.new_element_equipment_id,
            Equipment.equipment_name,
        ],
    },
    {
        "name": "malfunctions",
        "search_field": "malfunction_id",
        "func": "_get_used_items_with_case_join",
        "args": [
            Malfunction,
            RepairCaseEquipment.malfunction_id,
            Malfunction.defect_name,
        ],
    },
    # Даты и номера уведомлений (из WarrantyWork)
    {
        "name": "notification_numbers",
        "search_field": "notification_number",
        "func": "_get_distinct_column_options",
        "args": [WarrantyWork.notification_number],
    },
    {
        "name": "notification_dates",
        "search_field": "notification_date",
        "func": "_get_distinct_column_options",
        "args": [WarrantyWork.notification_date],
    },
    {
        "name": "re_notification_dates",
        "search_field": "re_notification_date",
        "func": "_get_distinct_column_options",
        "args": [WarrantyWork.re_notification_date],
    },
    {
        "name": "re_notification_numbers",
        "search_field": "re_notification_number",
        "func": "_get_distinct_column_options",
        "args": [WarrantyWork.re_notification_number],
    },
    {
        "name": "response_letter_dates",
        "search_field": "response_letter_date",
        "func": "_get_distinct_column_options",
        "args": [WarrantyWork.response_letter_date],
    },
    {
        "name": "claim_act_dates",
        "search_field": "claim_act_date",
        "func": "_get_distinct_column_options",
        "args": [WarrantyWork.claim_act_date],
    },
    {
        "name": "work_completion_act_dates",
        "search_field": "work_completion_act_date",
        "func": "_get_distinct_column_options",
        "args": [WarrantyWork.work_completion_act_date],
    },
    {
        "name": "response_letter_numbers",
        "search_field": "response_letter_number",
        "func": "_get_distinct_column_options",
        "args": [WarrantyWork.response_letter_number],
    },
    {
        "name": "claim_act_numbers",
        "search_field": "claim_act_number",
        "func": "_get_distinct_column_options",
        "args": [WarrantyWork.claim_act_number],
    },
    {
        "name": "work_completion_act_numbers",
        "search_field": "work_completion_act_number",
        "func": "_get_distinct_column_options",
        "args": [WarrantyWork.work_completion_act_number],
    },
    # Summaries для рекламационной работы
    {
        "name": "notification_summaries",
        "func": "_get_used_items_from_warranty",
        "args": [
            NotificationSummary,
            WarrantyWork.notification_summary_id,
            NotificationSummary.notification_summary_name,
        ],
    },
    {
        "name": "response_summaries",
        "func": "_get_used_items_from_warranty",
        "args": [
            ResponseSummary,
            WarrantyWork.response_summary_id,
            ResponseSummary.response_summary_name,
        ],
    },
    {
        "name": "decision_summaries",
        "func": "_get_used_items_from_warranty",
        "args": [
            DecisionSummary,
            WarrantyWork.decision_summary_id,
            DecisionSummary.decision_summary_name,
        ],
    },
    # Акт исследования
    {
        "name": "research_statuses",
        "func": "_get_used_items_from_warranty",
        "args": [
            ResearchStatus,
            WarrantyWork.research_status_id,
            ResearchStatus.status_name,
        ],
    },
    {
        "name": "investigation_reasons",
        "func": "_get_used_items_from_warranty",
        "args": [
            InvestigationReason,
            WarrantyWork.investigation_reason_id,
            InvestigationReason.reason_name,
        ],
    },
    {
        "name": "research_documents",
        "search_field": "research_document",
        "func": "_get_distinct_column_options",
        "args": [WarrantyWork.research_document],
    },
    {
        "name": "shipping_providers",
        "func": "_get_used_items_from_waybill",
        "args": [
            ShippingProvider,
            WaybillDoc.to_supplier_provider_id,
            ShippingProvider.name_provider,
        ],
    },
    {
        "name": "from_shipping_providers",
        "func": "_get_used_items_from_waybill",
        "args": [
            ShippingProvider,
            WaybillDoc.from_supplier_provider_id,
            ShippingProvider.name_provider,
        ],
    },
    {
        "name": "ttn_replacement",
        "search_field": "ttn_replacement",
        "func": "_get_distinct_column_options",
        "args": [WaybillDoc.ttn_replacement],
    },
    {
        "name": "ttn_from_rc",
        "search_field": "ttn_from_rc",
        "func": "_get_distinct_column_options",
        "args": [WaybillDoc.ttn_from_rc],
    },
    {
        "name": "ttn_to_supplier",
        "search_field": "ttn_to_supplier",
        "func": "_get_distinct_column_options",
        "args": [WaybillDoc.ttn_to_supplier],
    },
    {
        "name": "ttn_from_supplier",
        "search_field": "ttn_from_supplier",
        "func": "_get_distinct_column_options",
        "args": [WaybillDoc.ttn_from_supplier],
    },
    {
        "name": "ttn_replacement_dates",
        "search_field": "ttn_replacement_date",
        "func": "_get_distinct_column_options",
        "args": [WaybillDoc.ttn_replacement_date],
    },
    {
        "name": "ttn_from_rc_dates",
        "search_field": "ttn_from_rc_date",
        "func": "_get_distinct_column_options",
        "args": [WaybillDoc.ttn_from_rc_date],
    },
    {
        "name": "ttn_to_supplier_dates",
        "search_field": "ttn_to_supplier_date",
        "func": "_get_distinct_column_options",
        "args": [WaybillDoc.ttn_to_supplier_date],
    },
    {
        "name": "ttn_from_supplier_dates",
        "search_field": "ttn_from_supplier_date",
        "func": "_get_distinct_column_options",
        "args": [WaybillDoc.ttn_from_supplier_date],
    },
]
