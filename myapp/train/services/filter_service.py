from datetime import date
from sqlalchemy import select, func, cast, exists, distinct, or_, true
from sqlalchemy.orm import aliased
from sqlalchemy.dialects.postgresql import JSONB

from myapp.database.query_builders.case_control_queries import (
    controlled_by, task_filter_conditions, task_status_options_stmt,
)
from myapp.database.query_builders.profile_case_queries import CASE_STAT_GROUPS, case_stat_condition
from myapp.database.query_builders.expressions import build_status_subquery
from myapp.database.query_builders.filter_conditions import apply_filter_conditions
from myapp.database.query_builders.query_case_builders import (
    display_numbers_stmt,
    load_detail_relations,
    numbered_cases,
)
from myapp.models.auxiliaries import DestinationType, EquipmentOwner, RegionalCenter, RepairPerformer, RepairType, Supplier
from myapp.models.malfunctions import Malfunction
from myapp.models.repair_case_equipment import RepairCaseEquipment as Case
from myapp.models.warranty_work import DecisionSummary, NotificationSummary, ResponseSummary, WarrantyWork
from myapp.models.waybill_docs import ShippingProvider, WaybillDoc
from myapp.models.product_passports import ProductPassportNode
from myapp.models.user import User
from myapp.schemas.case_tasks import CaseTaskFilters
from myapp.train.models.case_details import TrainCaseDetails
from myapp.train.models.equipment import TrainEquipment
from myapp.train.models.train_models import TrainModel
from myapp.services.reference_service import ReferenceService
from myapp.services.warranty_service import WarrantyService

# Фильтры поездных случаев
TRAIN_FILTER_COLUMNS = {
    **{
        column.key: column
        for column in Case.__table__.columns
        if column.key
        in {
            "regional_center_id",
            "malfunction_id",
            "repair_type_id",
            "supplier_id",
            "user_id",
            "equipment_owner_id",
            "performed_by_id",
            "destination_id",
            "component_serial_number_old",
            "element_serial_number_old",
            "component_serial_number_new",
            "element_serial_number_new",
        }
    },
    **{
        column.key: column
        for column in WarrantyWork.__table__.columns
        if column.key
        not in {
            "id",
            "case_id",
            *WarrantyService.TRAIN_UNSUPPORTED_FIELDS,
        }
    },
    **{
        column.key: column
        for column in WaybillDoc.__table__.columns
        if column.key not in {"id", "case_id"}
    },
    "locomotive_model_id": TrainCaseDetails.train_model_id,
    "locomotive_number": TrainCaseDetails.train_number,
    "component_equipment_id": TrainCaseDetails.component_id,
    "element_equipment_id": TrainCaseDetails.element_id,
    "new_component_equipment_id": TrainCaseDetails.new_component_id,
    "new_element_equipment_id": TrainCaseDetails.new_element_id,
}


TRAIN_SUGGESTION_REFERENCES = {
    "component_equipment_id": (TrainEquipment.id, TrainEquipment.equipment_name),
    "element_equipment_id": (TrainEquipment.id, TrainEquipment.equipment_name),
    "new_component_equipment_id": (TrainEquipment.id, TrainEquipment.equipment_name),
    "new_element_equipment_id": (TrainEquipment.id, TrainEquipment.equipment_name),
    "malfunction_id": (Malfunction.id, Malfunction.defect_name),
    "supplier_id": (Supplier.id, Supplier.supplier_name),
}
TRAIN_SUGGESTION_DATES = frozenset({
    "notification_date", "response_letter_date", "claim_act_date", "work_completion_act_date",
    "ttn_replacement_date", "ttn_from_rc_date", "ttn_to_supplier_date", "ttn_from_supplier_date",
})
TRAIN_SUGGESTION_FIELDS = frozenset({
    *TRAIN_SUGGESTION_REFERENCES,
    *TRAIN_SUGGESTION_DATES,
    "locomotive_number",
    "wagon_number",
    "component_serial_number_old",
    "element_serial_number_old",
    "component_serial_number_new",
    "element_serial_number_new",
    "notification_number",
    "response_letter_number",
    "claim_act_number",
    "work_completion_act_number",
    "ttn_replacement",
    "ttn_from_rc",
    "ttn_to_supplier",
    "ttn_from_supplier",
})


def _train_filter_base():
    return (
        select(Case.id)
        .select_from(Case)
        .join(TrainCaseDetails, TrainCaseDetails.case_id == Case.id)
        .where(Case.direction == "train")
    )


def _wagon_nodes():
    """Разворачивает только ID вагонов случая для индексного JOIN по узлу"""
    ids = func.jsonb_array_elements_text(
        cast(TrainCaseDetails.wagon_node_ids, JSONB)
    ).table_valued("value").lateral()
    return ids, ProductPassportNode.id == cast(ids.c.value, ProductPassportNode.id.type)


def _wagon_number():
    return func.substring(ProductPassportNode.tree_name, r"^Вагон[[:space:]]*№[[:space:]]*([0-9]+)[[:space:]]*$")


def _wagon_filter_value(number):
    """Старые JSON-числа допустимы, строковые номера остаются точными"""
    value = str(number).strip()
    if not value.isascii() or not value.isdecimal():
        raise ValueError("Некорректный номер вагона")
    return value


def apply_train_filters(stmt, filters, user_id: int | None = None):
    """Применяет поездные фильтры до подсчёта и пагинации"""
    stmt = stmt.outerjoin(WarrantyWork, WarrantyWork.case_id == Case.id).outerjoin(
        WaybillDoc, WaybillDoc.case_id == Case.id
    )
    if filters.get("case_stat") in CASE_STAT_GROUPS:
        stmt = stmt.where(case_stat_condition(Case.id, filters["case_stat"]))
    if filters.get("on_control") is True:
        stmt = stmt.where(controlled_by(user_id))
    case_id = filters.get("case_id")
    if type(case_id) is int and case_id > 0:
        stmt = stmt.where(Case.id == case_id)
    profile_owners = filters.get("profile_owners")
    if isinstance(profile_owners, list):
        stmt = stmt.where(Case.user_id.in_([value for value in profile_owners if type(value) is int]))
    if filters.get("status"):
        stmt = stmt.where(build_status_subquery("train").in_(filters["status"]))
    conditions = task_filter_conditions(CaseTaskFilters.model_validate(filters), user_id)
    empty_fields = []
    fields = []
    for key, column in TRAIN_FILTER_COLUMNS.items():
        values = filters.get(key)
        if not isinstance(values, list) or not values:
            continue
        if "__empty__" in values:
            empty_fields.append(column.key)
        converter = column.type.python_type
        clean = [
            date.fromisoformat(value) if converter is date else converter(value)
            for value in values
            if value != "__empty__"
        ]
        fields.append((clean, column))
    apply_filter_conditions(conditions, fields, empty_fields)
    if conditions:
        stmt = stmt.where(*conditions)
    for key, operator in (
        ("date_from", Case.fault_date.__ge__),
        ("date_to", Case.fault_date.__le__),
    ):
        if filters.get(key):
            stmt = stmt.where(operator(date.fromisoformat(filters[key])))
    wagons = filters.get("wagon_number", [])
    if wagons:
        ids, match = _wagon_nodes()
        stmt = stmt.where(
            exists(
                select(ProductPassportNode.id)
                .select_from(ids)
                .join(ProductPassportNode, match)
                .where(_wagon_number().in_([_wagon_filter_value(number) for number in wagons]))
                .correlate(TrainCaseDetails)
            )
        )
    return stmt


def train_case_query(filters, sort_order, search, user_id):
    """Общая выборка для списка и экспорта: точный номер и фильтры до пагинации"""
    numbered = numbered_cases("train")
    stmt = (
        select(Case, TrainCaseDetails, numbered.c.display_number)
        .join(TrainCaseDetails, TrainCaseDetails.case_id == Case.id)
        .join(numbered, numbered.c.id == Case.id)
        .options(*load_detail_relations())
        .order_by(Case.id.asc() if sort_order == "asc" else Case.id.desc())
    )
    if search:
        stmt = stmt.where(numbered.c.display_number == int(search))
    return apply_train_filters(stmt, filters, user_id)


async def train_case_numbers(session, search, limit):
    """Ищет по префиксу, в отличие от точного поиска номера в списке"""
    stmt = display_numbers_stmt("train", search, limit)
    return list((await session.scalars(stmt)).all())


def train_filter_suggestion_stmt(field, query, filters, user_id):
    """Подсказки ограничены поездными случаями, включая черновик других полей"""
    if field not in TRAIN_SUGGESTION_FIELDS:
        raise ValueError("Для этого поля нет поиска по подсказкам")
    scope = {key: value for key, value in filters.items() if key != field}
    if isinstance(scope.get("empty_fields"), list):
        scope["empty_fields"] = [key for key in scope["empty_fields"] if key != field]
    stmt = apply_train_filters(_train_filter_base(), scope, user_id)
    if field == "wagon_number":
        ids, match = _wagon_nodes()
        stmt = stmt.join(ids, true()).join(ProductPassportNode, match)
        value = raw_label = label = _wagon_number()
    elif field in TRAIN_SUGGESTION_REFERENCES:
        value, raw_label = TRAIN_SUGGESTION_REFERENCES[field]
        stmt = stmt.join(value.class_, value == TRAIN_FILTER_COLUMNS[field])
        label = func.replace(raw_label, "_", " ") if value.class_ is TrainEquipment else raw_label
    elif field in TRAIN_SUGGESTION_DATES:
        column = TRAIN_FILTER_COLUMNS[field]
        value = raw_label = func.to_char(column, "YYYY-MM-DD")
        label = func.to_char(column, "DD.MM.YYYY")
    else:
        value = raw_label = label = TRAIN_FILTER_COLUMNS[field]
    matches = label.icontains(query, autoescape=True)
    if label is not raw_label:
        matches = or_(matches, raw_label.icontains(query, autoescape=True))
    return (
        stmt.with_only_columns(value, label)
        .where(value.is_not(None), func.btrim(label) != "", matches)
        .distinct()
        .order_by(label, value)
        .limit(20)
    )


async def train_filter_suggestions(session, field, query, filters, user_id):
    """Не загружает весь справочник или все серийные номера при поиске"""
    stmt = train_filter_suggestion_stmt(field, query, filters, user_id)
    return [{"value": value, "label": label} for value, label in (await session.execute(stmt)).all()]


COMPACT_TRAIN_REFERENCES = {
    "locomotive_model_id": ("locomotive_models", TrainModel.train_model_name),
    "regional_center_id": ("regional_centers", RegionalCenter.regional_center_name),
    "repair_type_id": ("repair_types", RepairType.repair_types_name),
    "equipment_owner_id": ("equipment_owners", EquipmentOwner.equipment_owners_name),
    "performed_by_id": ("performed_by", RepairPerformer.repair_performers_name),
    "destination_id": ("destinations", DestinationType.destination_types_name),
    "user_id": ("users", User.full_name),
    "notification_summary_id": ("notification_summaries", NotificationSummary.notification_summary_name),
    "response_summary_id": ("response_summaries", ResponseSummary.response_summary_name),
    "decision_summary_id": ("decision_summaries", DecisionSummary.decision_summary_name),
    "to_supplier_provider_id": ("shipping_providers", ShippingProvider.name_provider),
    "from_supplier_provider_id": ("from_shipping_providers", ShippingProvider.name_provider),
}


def train_compact_options_stmt(filters, user_id):
    """Собирает оставшиеся малые списки одним SQL без полей подсказок"""
    stmt = apply_train_filters(_train_filter_base(), filters, user_id)
    aggregates = []
    for field, (option_key, name_col) in COMPACT_TRAIN_REFERENCES.items():
        ref = aliased(name_col.class_)
        stmt = stmt.outerjoin(ref, ref.id == TRAIN_FILTER_COLUMNS[field])
        name = getattr(ref, name_col.key)
        if field == "user_id":
            name = func.coalesce(func.nullif(name, ""), ref.login)
        fields = ["id", ref.id, "name", name]
        if field == "repair_type_id":
            fields.extend(("auto_fill_strategy", ref.auto_fill_strategy))
        aggregates.append(
            func.jsonb_agg(distinct(func.jsonb_build_object(*fields)))
            .filter(ref.id.is_not(None))
            .label(option_key)
        )

    status = build_status_subquery("train")
    aggregates.append(func.array_agg(distinct(status)).label("statuses"))
    return stmt.with_only_columns(*aggregates)


async def _train_task_statuses(session, filters, user_id):
    task_filters = CaseTaskFilters.model_validate(filters)
    if not task_filters.task_kind or user_id is None:
        return []
    case_ids = apply_train_filters(
        _train_filter_base(), {**filters, **task_filters.status_scope().model_dump()}, user_id
    ).correlate(None)
    stmt = task_status_options_stmt(task_filters, user_id, case_ids)
    return list((await session.scalars(stmt)).all())


async def train_filter_options(session, filters=None, user_id: int | None = None, *, compact=False):
    """Возвращает списки поездных фильтров; новая панель не запрашивает длинные варианты"""
    filters = filters or {}
    if compact:
        stmt = train_compact_options_stmt(filters, user_id)
        row = (await session.execute(stmt)).mappings().one()
        result = {}
        for key, values in row.items():
            if key == "statuses":
                result[key] = sorted(value for value in (values or []) if value is not None)
            else:
                result[key] = sorted(
                    values or [], key=lambda option: (option["name"] or "", option["id"]),
                )
        result["task_statuses"] = await _train_task_statuses(session, filters, user_id)
        return result

    result = dict(await ReferenceService.get_case_form_references())
    aliases = {
        "locomotive_model_id": "locomotive_models",
        "locomotive_number": "locomotive_numbers",
        "component_equipment_id": "components",
        "element_equipment_id": "elements",
        "new_component_equipment_id": "new_components",
        "new_element_equipment_id": "new_elements",
        "component_serial_number_old": "component_serial_numbers",
        "element_serial_number_old": "element_serial_numbers",
        "component_serial_number_new": "component_serial_numbers_new",
        "element_serial_number_new": "element_serial_numbers_new",
    }
    reference_options = {
        key: list(value) for key, value in result.items() if isinstance(value, list)
    }
    reference_keys = {
        "regional_center_id": "regional_centers",
        "malfunction_id": "malfunctions",
        "repair_type_id": "repair_types",
        "supplier_id": "suppliers",
        "equipment_owner_id": "equipment_owners",
        "performed_by_id": "performed_by",
        "destination_id": "destinations",
        "notification_summary_id": "notification_summaries",
        "response_summary_id": "response_summaries",
        "decision_summary_id": "decision_summaries",
        "to_supplier_provider_id": "shipping_providers",
        "from_supplier_provider_id": "from_shipping_providers",
    }
    base = _train_filter_base()
    equipment = {
        e.id: e.equipment_name.replace("_", " ")
        for e in (await session.scalars(select(TrainEquipment))).all()
    }
    models = {
        m.id: m.train_model_name
        for m in (await session.scalars(select(TrainModel))).all()
    }
    columns = list(TRAIN_FILTER_COLUMNS.items())
    option_stmt = base.with_only_columns(*(column for _, column in columns))
    rows = (
        await session.execute(apply_train_filters(option_stmt, filters, user_id))
    ).all()
    for index, (key, column) in enumerate(columns):
        if key.endswith("_id") and key not in aliases and key not in reference_keys:
            continue
        values = {row[index] for row in rows}
        values = sorted(
            (v for v in values if v is not None and str(v).strip()), key=str
        )
        option_key = reference_keys.get(
            key,
            aliases.get(key, key + "s" if key.endswith(("_number", "_date")) else key),
        )
        if key in reference_keys:
            source_key = (
                "shipping_providers"
                if key == "from_supplier_provider_id"
                else option_key
            )
            used_ids = set(values)
            result[option_key] = [
                option
                for option in reference_options.get(source_key, [])
                if option["id"] in used_ids
            ]
            continue
        if key.endswith("_date"):
            result[option_key] = [str(v) for v in values]
        else:
            names = (
                models
                if key == "locomotive_model_id"
                else equipment if "equipment_id" in key else {}
            )
            result[option_key] = [dict(id=v, name=names.get(v, str(v))) for v in values]
    filtered_case_ids = apply_train_filters(base, filters, user_id).subquery()
    result["users"] = [
        dict(id=user_id, name=full_name or login)
        for user_id, full_name, login in (
            await session.execute(
                select(User.id, User.full_name, User.login)
                .join(Case, Case.user_id == User.id)
                .where(Case.id.in_(select(filtered_case_ids.c.id)))
                .distinct()
                .order_by(User.full_name, User.id)
            )
        ).all()
    ]
    wagon = _wagon_number()
    ids, match = _wagon_nodes()
    wagons = (
        await session.scalars(
            select(wagon)
            .select_from(TrainCaseDetails)
            .join(ids, true())
            .join(ProductPassportNode, match)
            .where(TrainCaseDetails.case_id.in_(select(filtered_case_ids.c.id)), wagon.is_not(None))
            .distinct()
        )
    ).all()
    result["wagons"] = [
        {"id": int(number) if str(int(number)) == number else number, "name": number}
        for number in sorted(wagons, key=lambda value: (int(value), value))
    ]
    status_stmt = base.with_only_columns(build_status_subquery("train"))
    statuses = apply_train_filters(status_stmt, filters, user_id).distinct()
    result["statuses"] = list((await session.scalars(statuses)).all())
    result["task_statuses"] = await _train_task_statuses(session, filters, user_id)
    return result
