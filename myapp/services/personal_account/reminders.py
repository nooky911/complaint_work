import asyncio
import logging
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy import delete, func, select, update

from myapp.database.transactional import transactional
from myapp.database.base import async_session_maker
from myapp.database.query_builders.case_control_queries import visible_task_case_ids
from myapp.database.query_builders.profile_case_queries import BUSINESS_DATE
from myapp.database.query_builders.query_case_builders import case_display_number
from myapp.loco.models.equipment import Equipment
from myapp.loco.services.equipment_service import EquipmentService
from myapp.models.auxiliaries import LocomotiveModel, Supplier
from myapp.train.models.case_details import TrainCaseDetails
from myapp.train.models.equipment import TrainEquipment
from myapp.train.models.train_models import TrainModel
from myapp.models.case_task import CaseTask
from myapp.models.repair_case_equipment import RepairCaseEquipment as Case

logger = logging.getLogger(__name__)
READ_RETENTION = timedelta(hours=72)


def expired_reminder():
    """Определяет прочитанные напоминания, срок хранения которых истёк"""
    return (CaseTask.kind == "reminder") & (
        CaseTask.reminder_read_at <= func.now() - READ_RETENTION
    )


def due_reminders(user_id):
    """Ограничивает доставку собственными наступившими напоминаниями по доступным случаям"""
    return (
        CaseTask.kind == "reminder",
        CaseTask.author_id == user_id,
        CaseTask.recipient_id == user_id,
        CaseTask.reminder_date <= BUSINESS_DATE.scalar_subquery(),
        CaseTask.case_id.in_(visible_task_case_ids(user_id)),
    )


async def reminder_case_context(session, case, restricted):
    """Находит транспорт и ближайший узел с поставщиком, указанным в случае"""
    if case.direction == "train":
        train = await session.get(TrainCaseDetails, case.id)
        model = await session.get(TrainModel, train.train_model_id) if train else None
        model_name = model.train_model_name if model else None
        number = train.train_number if train else None
        equipment_model = TrainEquipment
        equipment_id = (train.element_id or train.component_id or train.equipment_id) if train else None
    else:
        model = await session.get(LocomotiveModel, case.locomotive_model_id) if case.locomotive_model_id else None
        model_name = model.locomotive_model_name if model else None
        number = case.locomotive_number
        equipment_model = Equipment
        equipment_id = case.element_equipment_id or case.component_equipment_id

    vehicle = " ".join(part for part in (model_name, f"№{number}" if number else None) if part)
    if restricted or case.supplier_id is None:
        return {"vehicle": vehicle}
    supplier = await session.get(Supplier, case.supplier_id)
    equipment_name = None
    visited = set()
    while equipment_id is not None and equipment_id not in visited:
        visited.add(equipment_id)
        equipment = await session.get(equipment_model, equipment_id)
        if equipment is None:
            break
        supplier_id = equipment.supplier_id
        if equipment_model is Equipment:
            supplier_id = EquipmentService.apply_supplier_override(
                supplier_id, number, case.locomotive_model_id
            )
        if supplier_id == case.supplier_id:
            equipment_name = equipment.equipment_name
            break
        equipment_id = equipment.parent_id
    return {
        "vehicle": vehicle,
        "equipment": equipment_name,
        "supplier": supplier.supplier_name if supplier else None,
    }


async def next_reminder(session, user_id, *, restricted=False):
    """Возвращает первое непрочитанное напоминание с номером случая"""
    number = case_display_number()
    stmt = (
        select(
            CaseTask.id, CaseTask.case_id, CaseTask.revision, CaseTask.message,
            CaseTask.reminder_date, Case.direction, number.label("number"),
        )
        .join(Case, Case.id == CaseTask.case_id)
        .where(*due_reminders(user_id), CaseTask.reminder_read_at.is_(None))
        .order_by(CaseTask.reminder_date, CaseTask.id)
        .limit(1)
    )
    row = (await session.execute(stmt)).mappings().first()
    if row is None:
        return None
    case = await session.get(Case, row["case_id"])
    context = await reminder_case_context(session, case, restricted) if case else {}
    return {**row, **context}


@transactional
async def acknowledge_reminder(session, user_id, reminder_id, revision, read):
    """Фиксирует показ или прочтение текущей версии напоминания"""
    scope = (*due_reminders(user_id), CaseTask.id == reminder_id, CaseTask.revision == revision)
    timestamp = func.now()
    values = {"reminder_delivered_at": func.coalesce(CaseTask.reminder_delivered_at, timestamp)}
    if read:
        values["reminder_read_at"] = func.coalesce(CaseTask.reminder_read_at, timestamp)
    result = await session.execute(update(CaseTask).where(*scope).values(**values))
    if not result.rowcount:
        raise HTTPException(409, "Напоминание изменилось или больше недоступно")


async def run_reminder_cleanup():
    """Удаляет напоминания через трое суток после прочтения"""
    while True:
        try:
            async with async_session_maker.begin() as session:
                await session.execute(delete(CaseTask).where(expired_reminder()))
        except Exception:
            logger.exception("Не удалось удалить просроченные прочитанные напоминания")
        await asyncio.sleep(300)
