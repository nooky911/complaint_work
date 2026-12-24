from sqlalchemy import func, select

from myapp.models.auxiliaries import RegionalCenter
from myapp.models.warranty_work import WarrantyWork
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.waybill_docs import WaybillDoc

# SQL-выражение для статуса
status_expr = func.calculate_case_status(
    WarrantyWork.notification_summary_id,
    WarrantyWork.response_summary_id,
    WarrantyWork.decision_summary_id,
    WarrantyWork.work_completion_act_number,
    WarrantyWork.claim_act_number,
    WarrantyWork.re_notification_number,
    WarrantyWork.re_notification_date,
    WarrantyWork.notification_date,
    RepairCaseEquipment.repair_type_id,
    RepairCaseEquipment.destination_id,
    WaybillDoc.ttn_from_rc,
    WaybillDoc.ttn_to_supplier,
    WaybillDoc.ttn_replacement,
    WaybillDoc.ttn_from_supplier,
    WarrantyWork.response_letter_number,
    WarrantyWork.research_document,
).label("calculated_status")


# Поездной статус использует ту же SQL-цепочку с собственными правилами БД
train_status_expr = func.calculate_train_case_status(
    WarrantyWork.notification_summary_id,
    WarrantyWork.response_summary_id,
    WarrantyWork.decision_summary_id,
    WarrantyWork.work_completion_act_number,
    WarrantyWork.claim_act_number,
    WarrantyWork.notification_date,
    RepairCaseEquipment.repair_type_id,
    RepairCaseEquipment.destination_id,
    WaybillDoc.ttn_from_rc,
    WaybillDoc.ttn_to_supplier,
    WaybillDoc.ttn_replacement,
    WaybillDoc.ttn_from_supplier,
).label("calculated_status")


def build_status_subquery(direction="loco"):
    """Создает подзапрос для вычисления статуса"""
    calculated_status = (
        select(train_status_expr if direction == "train" else status_expr)
        .select_from(WarrantyWork)
        .outerjoin(WaybillDoc, WaybillDoc.case_id == WarrantyWork.case_id)
        .where(WarrantyWork.case_id == RepairCaseEquipment.id)
        .correlate(RepairCaseEquipment)
        .scalar_subquery()
    )
    return func.coalesce(
        calculated_status, "Ожидает отправки уведомления поставщику"
    ).label("calculated_status")


def regional_center_access_key():
    """Возвращает номер РЦ в формате правил ограниченного просмотра"""
    return func.regexp_replace(
        RegionalCenter.regional_center_name, r"^РЦ\s*([0-9]+).*$", r"\1"
    )
