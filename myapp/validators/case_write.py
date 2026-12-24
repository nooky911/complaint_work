from __future__ import annotations
from datetime import date
from typing import TYPE_CHECKING

from myapp.services import CaseValidationError
from myapp.utils.business_date import get_business_date

if TYPE_CHECKING:
    from myapp.models.warranty_work import WarrantyWork
    from myapp.schemas.cases import CaseCreate, CaseUpdate
    from myapp.schemas.warranty import WarrantyWorkBase
    from myapp.schemas.waybill import WaybillDocBase
    from myapp.train.schemas.cases import TrainCaseInput


def validate_case_write(data: CaseCreate | CaseUpdate | TrainCaseInput) -> None:
    """Проверяет общие правила записи без ограничений чтения старых данных"""
    provided = data.model_fields_set
    for field in (
        "component_manufacture_date_old",
        "element_manufacture_date_old",
        "component_manufacture_date_new",
        "element_manufacture_date_new",
    ):
        value = getattr(data, field) if field in provided else None
        if value is not None and any(character.isalpha() for character in value):
            raise CaseValidationError(field)
    for item in data.manual_faulty_items or []:
        if item.manufacture_date and any(
            character.isalpha() for character in item.manufacture_date
        ):
            raise CaseValidationError("manual_faulty_items", "Проверьте дату изготовления")
    for item in data.replacement_items or []:
        value = item.manufacture_date_text
        if value and any(character.isalpha() for character in value):
            raise CaseValidationError("replacement_items")
    if "fault_date" in provided:
        if (
            data.fault_date is None
            or data.fault_date.year < 2000
            or data.fault_date > get_business_date()
        ):
            raise CaseValidationError(
                "fault_date", "Укажите дату неисправности с 2000 года, не позже сегодняшней"
            )
    if data.mileage is not None and data.mileage < 0:
        raise CaseValidationError("mileage", "Пробег не может быть отрицательным")
    for field in (
        "component_quantity",
        "element_quantity",
        "new_component_quantity",
        "new_element_quantity",
    ):
        value = getattr(data, field)
        if value is not None and value < 1:
            raise CaseValidationError(field, "Количество выбранного оборудования должно быть не меньше 1")
    if "component_quantity" in provided and data.component_quantity is None:
        raise CaseValidationError("component_quantity", "Укажите количество выбранного оборудования")
    warranty = getattr(data, "warranty_work", None)
    if warranty is not None:
        validate_warranty_dates(warranty, data.fault_date)
    waybill = getattr(data, "waybill_doc", None)
    if waybill is not None:
        validate_waybill_dates(waybill)


def validate_warranty_dates(
    data: WarrantyWorkBase,
    fault_date: date | None = None,
    existing: WarrantyWork | None = None,
    *,
    validate_existing: bool = False,
) -> None:
    """Проверяет изменяемые даты и их связь с датой неисправности"""
    changed = data.model_dump(exclude_unset=True)
    for field in (
        "notification_date",
        "re_notification_date",
        "response_letter_date",
        "claim_act_date",
        "work_completion_act_date",
    ):
        if not validate_existing and field not in changed:
            continue
        value = changed[field] if field in changed else getattr(existing, field, None)
        if value is None:
            continue
        if value.year < 2000 or value > get_business_date():
            raise CaseValidationError(field, "Дата документа должна быть с 2000 года и не позже сегодняшней")
        if fault_date is not None and value < fault_date:
            raise CaseValidationError(field, "Дата рекламационного документа не может быть раньше даты неисправности")


def validate_warranty_research(
    data: WarrantyWorkBase, existing: WarrantyWork | None = None,
) -> None:
    """Проверяет итоговую пару статуса исследования и причины при записи"""
    status_field = "research_status_id"
    reason_field = "investigation_reason_id"
    provided = data.model_fields_set
    if not provided.intersection((status_field, reason_field)):
        return

    status = data.research_status_id if status_field in provided else getattr(existing, status_field, None)
    reason = data.investigation_reason_id if reason_field in provided else getattr(existing, reason_field, None)
    if reason is None:
        return
    if status in (3, 5, 6):
        raise CaseValidationError(reason_field, f"Для статуса исследования {status} нельзя указывать причину")
    if status == 1 and reason not in (1, 2, 3, 4, 5):
        raise CaseValidationError(reason_field, "Для статуса исследования 1 доступны только причины 1-5")
    if status in (2, 4) and reason not in (6, 7, 8, 9):
        raise CaseValidationError(reason_field, "Для статуса исследования 2 или 4 доступны только причины 6-9")


def validate_waybill_dates(data: WaybillDocBase) -> None:
    """Проверяет даты ТТН, сохраняя возможность указывать будущую дату"""
    for field in (
        "ttn_replacement_date",
        "ttn_from_rc_date",
        "ttn_to_supplier_date",
        "ttn_from_supplier_date",
    ):
        value = getattr(data, field)
        if value is not None and value.year < 2000:
            raise CaseValidationError(field, "Дата ТТН должна быть с 2000 года")
