from datetime import date

from fastapi import HTTPException
from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.orm import aliased

from myapp.database.query_builders.case_control_queries import controlled_by
from myapp.database.query_builders.expressions import regional_center_access_key
from myapp.database.query_builders.query_case_builders import numbered_cases
from myapp.models.repair_case_equipment import RepairCaseEquipment as Case
from myapp.models.warranty_work import WarrantyWork

BASIC_FIELDS = (
    "fault_date",
    "locomotive_number",
    "section_mask",
    "mileage",
    "component_quantity",
    "element_quantity",
    "new_component_quantity",
    "new_element_quantity",
    "element_manufacture_date_new",
    "component_serial_number_old",
    "component_manufacture_date_old",
    "element_serial_number_old",
    "element_manufacture_date_old",
    "notes",
    "component_serial_number_new",
    "component_manufacture_date_new",
    "element_serial_number_new",
)
RELATION_FIELDS = (
    "supplier",
    "regional_center",
    "locomotive_model",
    "component_equipment",
    "element_equipment",
    "malfunction",
    "fault_discovered_at",
    "repair_type",
    "performed_by",
    "equipment_owner",
    "destination",
    "new_component_equipment",
    "new_element_equipment",
)
WARRANTY_FIELDS = (
    "notification_number",
    "notification_date",
    "re_notification_number",
    "re_notification_date",
    "response_letter_number",
    "response_letter_date",
    "claim_act_number",
    "claim_act_date",
    "work_completion_act_number",
    "work_completion_act_date",
    "research_document",
)
SUMMARY_FIELDS = (
    "notification_summary",
    "response_summary",
    "decision_summary",
    "research_status",
    "investigation_reason",
)
FILTER_FIELDS = ("display_number", *RELATION_FIELDS, *BASIC_FIELDS, *WARRANTY_FIELDS, *SUMMARY_FIELDS)


def join_named_relations(stmt, fields, source, keys):
    """Подключает справочники и добавляет их названия в разрешённые поля"""
    for key in keys:
        relation = getattr(source, key)
        model = relation.property.mapper.class_
        alias = aliased(model)
        name = next(c.key for c in model.__table__.columns if c.key.endswith("_name"))
        fields[key] = getattr(alias, name)
        fields[f"{key}_id"] = getattr(source, f"{key}_id")
        stmt = stmt.outerjoin(alias, relation)
    return stmt


def query_for(user):
    """Строит выборку только разрешённых колонок и РЦ"""
    numbered = numbered_cases("loco")
    fields = {"id": Case.id, "display_number": numbered.c.display_number}
    fields.update({key: getattr(Case, key) for key in BASIC_FIELDS})
    stmt = select().select_from(Case).join(numbered, numbered.c.id == Case.id)
    stmt = join_named_relations(stmt, fields, Case, RELATION_FIELDS)
    stmt = stmt.outerjoin(WarrantyWork, WarrantyWork.case_id == Case.id)
    fields.update({key: getattr(WarrantyWork, key) for key in WARRANTY_FIELDS})
    stmt = join_named_relations(stmt, fields, WarrantyWork, SUMMARY_FIELDS)
    stmt = stmt.where(
        Case.regional_center.has(
            regional_center_access_key().in_(user.allowed_rc_names)
        )
    )
    return (
        stmt.with_only_columns(*(value.label(key) for key, value in fields.items())),
        fields,
    )


def apply_filters(stmt, fields, filters, user_id: int | None = None):
    """Применяет разрешённые фильтры общего Dashboard внутри доступных РЦ"""
    for key, values in filters.items():
        if key == "on_control":
            if values is True:
                stmt = stmt.where(controlled_by(user_id))
            elif values is not False and values is not None:
                raise HTTPException(422, "Недопустимый фильтр")
            continue
        if values in (None, "", 0, []):
            continue
        if key in ("date_from", "date_to"):
            try:
                value = date.fromisoformat(values)
            except (TypeError, ValueError):
                raise HTTPException(422, "Некорректная дата")
            stmt = stmt.where(
                Case.fault_date >= value
                if key == "date_from"
                else Case.fault_date <= value
            )
            continue
        if key == "section_mask":
            if not isinstance(values, int) or not 1 <= values <= 7:
                raise HTTPException(422, "Некорректные секции")
            stmt = stmt.where(Case.section_mask.op("&")(values) != 0)
            continue
        if key in ("id", "supplier", "supplier_id") or key not in fields:
            raise HTTPException(422, "Недопустимый фильтр")
        if key == "display_number" and isinstance(values, int):
            values = [values]
        if not isinstance(values, list) or len(values) > 500:
            raise HTTPException(422, "Недопустимый фильтр")
        empty = None in values or "__empty__" in values
        conditions = [
            cast(fields[key], String).in_(
                [str(v) for v in values if v not in (None, "__empty__")]
            )
        ]
        if empty:
            conditions.append(
                or_(fields[key].is_(None), cast(fields[key], String) == "")
            )
        stmt = stmt.where(or_(*conditions))
    return stmt


async def list_cases(session, user, filters, page, size, sort_order="desc"):
    """Фильтрует разрешённые записи до подсчёта и пагинации"""
    stmt, fields = query_for(user)
    stmt = apply_filters(stmt, fields, filters, user.id)
    total = await session.scalar(select(func.count()).select_from(stmt.subquery()))
    order = Case.id.asc() if sort_order == "asc" else Case.id.desc()
    items = (
        (
            await session.execute(
                stmt.add_columns(controlled_by(user.id).label("on_control"))
                .order_by(order)
                .offset((page - 1) * size)
                .limit(size)
            )
        )
        .mappings()
        .all()
    )
    return {"items": [dict(row) for row in items], "total": total}


async def filter_options(session, user, filters):
    """Формирует справочники и варианты только из отфильтрованных строк доступных РЦ"""
    stmt, fields = query_for(user)
    stmt = apply_filters(stmt, fields, filters, user.id)
    # Один запрос вместо отдельного обращения к БД для каждой колонки
    rows = (await session.execute(stmt)).mappings().all()
    result = {
        key: sorted({row[key] for row in rows}, key=lambda v: str(v or ""))
        for key in FILTER_FIELDS
        if key != "supplier"
    }
    references = {}
    for key in {*RELATION_FIELDS, *SUMMARY_FIELDS} - {"supplier"}:
        pairs = {
            (row[f"{key}_id"], row[key]) for row in rows if row[f"{key}_id"] is not None
        }
        references[key] = [
            {"id": ident, "name": name}
            for ident, name in sorted(pairs, key=lambda pair: str(pair[1] or ""))
        ]
    return {"options": result, "references": references}


async def display_numbers(session, user, search):
    """Ищет разрешённые номера по префиксу, не меняя сквозную нумерацию"""
    stmt, fields = query_for(user)
    stmt = (
        stmt.with_only_columns(fields["display_number"])
        .where(cast(fields["display_number"], String).startswith(search))
        .order_by(fields["display_number"].desc())
        .limit(50)
    )
    return list((await session.scalars(stmt)).all())


async def get_case(session, user, case_id):
    """Возвращает только разрешённые поля доступной карточки"""
    stmt, _ = query_for(user)
    row = (await session.execute(stmt.where(Case.id == case_id))).mappings().first()
    return dict(row) if row is not None else None
