from collections.abc import Callable
from datetime import date
from sqlalchemy import SQLColumnExpression, String, and_, case, func, literal, or_, select
from sqlalchemy.sql.elements import ColumnElement
from sqlalchemy.sql.selectable import Subquery

from myapp.database.query_builders.query_case_builders import numbered_cases
from myapp.database.query_builders.expressions import build_status_subquery
from myapp.models.user import User
from myapp.loco.models.equipment import Equipment
from myapp.models.auxiliaries import LocomotiveModel, RegionalCenter, RepairType, Supplier
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.warranty_work import WarrantyWork
from myapp.schemas.omega.omega_stock import OmegaStockColumnFilter
from myapp.train.models.case_details import TrainCaseDetails
from myapp.train.models.equipment import TrainEquipment
from myapp.train.models.train_models import TrainModel

STOCK_CASE_COLUMNS = (
    "display_number",
    "regional_center",
    "locomotive",
    "equipment",
    "serial",
    "supplier",
    "notification",
    "act",
)


def _document_text(
    number: SQLColumnExpression[str | None],
    doc_date: SQLColumnExpression[date | None],
) -> ColumnElement[str | None]:
    """Формирует номер и дату документа для таблицы выбора"""
    return case(
        (
            number.is_not(None),
            func.concat(
                number,
                case(
                    (
                        doc_date.is_not(None),
                        func.concat(" от ", func.to_char(doc_date, "DD.MM.YYYY")),
                    ),
                    else_="",
                ),
            ),
        ),
        else_=None,
    )


def case_selection_table(
    direction: str, owner_scope: Callable[[], ColumnElement[bool]], *, task_selection: bool = False
) -> Subquery:
    """Собирает колонки выбора с общими номерами случаев до фильтрации"""
    r = RepairCaseEquipment
    train = direction == "train"
    equipment_model = TrainEquipment if train else Equipment
    component_id = (
        func.coalesce(TrainCaseDetails.component_id, TrainCaseDetails.equipment_id)
        if train
        else r.component_equipment_id
    )
    element_id = TrainCaseDetails.element_id if train else r.element_equipment_id
    numbered = numbered_cases(direction)
    show_element = and_(
        element_id.is_not(None),
        r.repair_type_id.in_(
            select(RepairType.id).where(RepairType.auto_fill_strategy == "LEVEL_4")
        ),
    )
    # Ближайший поставщик в классификаторе определяет обозначение оборудования
    ancestors = select(
        r.id.label("case_id"),
        equipment_model.id.label("equipment_id"),
        equipment_model.parent_id,
        equipment_model.supplier_id,
        equipment_model.equipment_name,
        literal(0).label("depth"),
        show_element.label("show_element"),
    ).select_from(r)
    if train:
        ancestors = ancestors.join(
            TrainCaseDetails, TrainCaseDetails.case_id == r.id
        )
    ancestors = (
        ancestors.join(
            equipment_model,
            equipment_model.id
            == case(
                (show_element, element_id),
                else_=component_id,
            ),
        )
        .where(owner_scope(), r.direction == direction)
        .cte("stock_equipment", recursive=True)
    )
    ancestors = ancestors.union_all(
        select(
            ancestors.c.case_id,
            equipment_model.id,
            equipment_model.parent_id,
            equipment_model.supplier_id,
            equipment_model.equipment_name,
            ancestors.c.depth + 1,
            ancestors.c.show_element,
        )
        .join(equipment_model, equipment_model.id == ancestors.c.parent_id)
        .where(
            ~ancestors.c.show_element,
            ancestors.c.supplier_id.is_(None),
            ancestors.c.depth < 30,
        )
    )
    equipment = (
        select(
            ancestors.c.case_id,
            ancestors.c.equipment_name,
        )
        .distinct(ancestors.c.case_id)
        .order_by(
            ancestors.c.case_id,
            case((ancestors.c.supplier_id.is_not(None), 0), else_=1),
            ancestors.c.depth,
        )
        .subquery()
    )
    serial = case(
        (show_element, r.element_serial_number_old),
        else_=r.component_serial_number_old,
    )
    made = case(
        (show_element, r.element_manufacture_date_old),
        else_=r.component_manufacture_date_old,
    )
    serial_text = case(
        (
            serial.is_not(None),
            func.concat(
                serial,
                case(
                    (
                        and_(made.is_not(None), made != ""),
                        func.concat(" (", made, ")"),
                    ),
                    else_="",
                ),
            ),
        ),
        else_=None,
    )
    w = WarrantyWork
    repeated = and_(
        w.re_notification_number.is_not(None), w.re_notification_number != ""
    )
    claim = and_(w.claim_act_number.is_not(None), w.claim_act_number != "")
    vehicle_name = (
        func.concat(TrainModel.train_model_name, " ", TrainCaseDetails.train_number)
        if train
        else func.concat(
            LocomotiveModel.locomotive_model_name, " ", r.locomotive_number
        )
    )
    statement = (
        select(
            r.id,
            numbered.c.display_number.cast(String).label("display_number"),
            RegionalCenter.regional_center_name.label("regional_center"),
            vehicle_name.label("locomotive"),
            equipment.c.equipment_name.label("equipment"),
            serial_text.label("serial"),
            Supplier.supplier_name.label("supplier"),
            _document_text(
                case(
                    (repeated, w.re_notification_number),
                    else_=w.notification_number,
                ),
                case((repeated, w.re_notification_date), else_=w.notification_date),
            ).label("notification"),
            _document_text(
                case(
                    (claim, w.claim_act_number), else_=w.work_completion_act_number
                ),
                case((claim, w.claim_act_date), else_=w.work_completion_act_date),
            ).label("act"),
        )
        .select_from(r)
        .join(numbered, r.id == numbered.c.id)
    )
    if train:
        statement = statement.join(
            TrainCaseDetails, TrainCaseDetails.case_id == r.id
        ).join(TrainModel, TrainModel.id == TrainCaseDetails.train_model_id)
    else:
        statement = statement.join(
            LocomotiveModel, LocomotiveModel.id == r.locomotive_model_id
        )
    if task_selection:
        statement = statement.add_columns(
            build_status_subquery(direction).label("status"),
            User.full_name.label("responsible"),
            r.user_id.label("responsible_id"),
        ).outerjoin(User, User.id == r.user_id)
    return (
        statement.join(RegionalCenter, r.regional_center_id == RegionalCenter.id)
        .outerjoin(equipment, r.id == equipment.c.case_id)
        .outerjoin(Supplier, Supplier.id == r.supplier_id)
        .outerjoin(w, w.case_id == r.id)
        .where(owner_scope(), r.direction == direction)
        .subquery("stock_cases")
    )


def case_selection_conditions(
    table: Subquery,
    filters: dict[str, OmegaStockColumnFilter],
    except_column: str | None = None,
    *,
    allowed_columns=STOCK_CASE_COLUMNS,
) -> list[ColumnElement[bool]]:
    """Проверяет и применяет мультифильтры колонок"""
    conditions = []
    for column, selection in filters.items():
        if column not in allowed_columns:
            raise ValueError("Неизвестная колонка фильтра")
        if len(selection.values) > 10000 or any(
            v is not None and len(v) > 2000 for v in selection.values
        ):
            raise ValueError("Слишком большой фильтр")
        if column == except_column:
            continue
        expr = table.c[column]
        values = [v for v in selection.values if v is not None]
        match = (
            or_(expr.in_(values), expr.is_(None))
            if None in selection.values
            else expr.in_(values)
        )
        if selection.mode == "include":
            conditions.append(match)
        else:
            conditions.append(
                ~match if None in selection.values else or_(expr.is_(None), ~match)
            )
    return conditions
