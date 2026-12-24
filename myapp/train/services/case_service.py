import json
from datetime import datetime, timezone
from fastapi import HTTPException
from sqlalchemy import select, func, text

from myapp.utils.equipment_hierarchy import inherited_equipment_value
from myapp.train.services.filter_service import train_case_query
from myapp.train.services.passport_selection_service import load_wagon_names
from myapp.train.services.case_validation_service import TrainCaseValidationService
from myapp.database.transactional import transactional
from myapp.services.case_events import notify_case_change
from myapp.database.query_builders.expressions import build_status_subquery
from myapp.database.query_builders.query_case_builders import load_detail_relations
from myapp.models.repair_case_equipment import RepairCaseEquipment as Case
from myapp.models.product_passports import ProductPassport
from myapp.models.warranty_work import WarrantyWork
from myapp.models.user import User
from myapp.models.waybill_docs import WaybillDoc
from myapp.schemas.case_tasks import CaseNoteFields
from myapp.schemas.cases import CaseDetail
from myapp.train.models.case_details import TrainCaseDetails
from myapp.train.models.equipment import TrainEquipmentMalfunction
from myapp.services import CaseValidationError
from myapp.services.case_data_service import CaseDataService
from myapp.services.passports.passport_case_service import PassportCaseService
from myapp.services.user_access_service import UserAccessService
from myapp.services.personal_account.case_tasks import apply_case_notes
from myapp.database.query_builders.case_control_queries import controlled_by
from myapp.services.personal_account.task_notifications import case_task_counts_column
from myapp.services.case_lock_service import CaseLockService
from myapp.services.case_status_service import CaseStatusService


COMMON_EXCLUDE = {
    *CaseNoteFields.model_fields,
    "user_id",
    "train",
    "warranty_work",
    "waybill_doc",
    "expected_revision",
    "passport_links",
    "replacement_items",
    "locomotive_model_id",
    "locomotive_number",
    "section_mask",
    "component_equipment_id",
    "element_equipment_id",
    "new_component_equipment_id",
    "new_element_equipment_id",
}


class TrainCaseService:
    """Общие записи случаев с поездной идентификацией и классификатором"""

    @staticmethod
    async def can_edit(session, user, owner_id):
        """Разрешает запись только своему направлению и владельцу либо напарнику"""
        return await UserAccessService.can_edit_owner(
            session, user, owner_id, direction="train"
        )

    @staticmethod
    async def list_cases(session, user, filters, page, limit, sort_order, search):
        """Собирает страницу со статусами, заменами, вагонами и правами без запросов по строке"""
        try:
            stmt = train_case_query(filters, sort_order, search, user.id)
        except (ValueError, TypeError) as exc:
            raise CaseValidationError("filters", "Некорректные фильтры") from exc
        case_ids = stmt.order_by(None).with_only_columns(Case.id).subquery()
        total = await session.scalar(select(func.count()).select_from(case_ids))
        rows = (
            await session.execute(
                stmt.add_columns(
                    build_status_subquery("train"),
                    case_task_counts_column(user.id),
                    controlled_by(user.id).label("on_control"),
                )
                .offset((page - 1) * limit)
                .limit(limit)
            )
        ).all()
        if not rows:
            return dict(items=[], total=total)
        wagon_ids = {node for _, details, _, _, _, _ in rows for node in details.wagon_node_ids}
        names = await load_wagon_names(session, wagon_ids)
        editable_owners = await UserAccessService.editable_owner_ids(
            session, user, "train"
        )
        await PassportCaseService.attach_replacements(
            session, [case for case, _, _, _, _, _ in rows]
        )
        items = []
        for case, details, number, status, counts, on_control in rows:
            CaseStatusService.enrich_case_with_status_and_creator(case, status)
            can_edit = editable_owners is None or case.user_id in editable_owners
            item = TrainCaseService.serialize(case, details, can_edit, names, number)
            item["task_counts"] = counts
            item["on_control"] = on_control
            items.append(item)
        return dict(items=items, total=total)

    @staticmethod
    async def get(session, case_id, user):
        """Собирает поездную карточку из общих отношений и расширения"""
        case = await CaseStatusService.get_case_with_status(
            session, case_id, load_detail_relations, direction="train"
        )
        if not case:
            raise HTTPException(404, "Поездной случай не найден")
        extension = await session.get(TrainCaseDetails, case_id)
        if extension is None:
            raise HTTPException(409, "Отсутствуют поездные данные случая")
        names = await load_wagon_names(session, extension.wagon_node_ids)
        number = await session.scalar(
            select(func.count())
            .select_from(Case)
            .where(Case.direction == "train", Case.id <= case.id)
        )
        await PassportCaseService.case_details(session, case)
        return TrainCaseService.serialize(
            case,
            extension,
            await TrainCaseService.can_edit(session, user, case.user_id),
            names,
            number,
        )

    @staticmethod
    def serialize(case, extension, can_edit, wagon_names, number):
        """Представляет общую запись с поездными данными для списка и карточки"""
        result = CaseDetail.model_validate(case).model_dump(mode="json")
        result["direction"] = "train"
        result["status"] = getattr(case, "status", None) or "Ожидает отправки уведомления поставщику"
        result["display_number"] = number
        result["train"] = {
            c.name: getattr(extension, c.name)
            for c in TrainCaseDetails.__table__.columns
            if c.name != "case_id"
        }
        result["train"]["wagon_names"] = [
            wagon_names.get(i, str(i)) for i in extension.wagon_node_ids
        ]
        result["can_edit"] = can_edit
        return result

    @staticmethod
    def duplicate_equipment_identity(data, train):
        """Сравнивает вагоны, экземпляры и ручные номера независимо от порядка выбора"""
        return (
            train.equipment_id,
            train.component_id,
            train.element_id,
            tuple(sorted(set(train.wagon_node_ids or []))),
            tuple(sorted(set(train.passport_node_ids or []))),
            CaseDataService.duplicate_serials(data.component_serial_number_old),
            CaseDataService.duplicate_serials(data.element_serial_number_old),
        )

    @staticmethod
    async def apply_passport_type_correction(session, case, role, old_id, new_id, equipment):
        """Исправляет совместимый тип в поездном расширении случая"""
        train = await session.get(TrainCaseDetails, case.id)
        if train is None:
            return False
        fields = ("equipment_id", "component_id", "element_id")
        if role == "element":
            field = "element_id"
        else:
            field = "component_id" if train.component_id else "equipment_id"
        if getattr(train, field) != old_id:
            return False

        selected = [
            new_id if key == field else getattr(train, key) for key in fields
        ]
        # Исправление типа не выбирает за пользователя другой компонент или элемент
        previous = None
        for level, equipment_id in enumerate(selected, 2):
            if equipment_id is None:
                continue
            item = equipment.get(equipment_id)
            if not item or item["level"] != level or (
                previous is not None and item["parent_id"] != previous
            ):
                return False
            previous = equipment_id
        leaf = previous
        if leaf == new_id and not await session.get(
            TrainEquipmentMalfunction, (leaf, case.malfunction_id)
        ):
            return False

        setattr(train, field, new_id)
        try:
            await TrainCaseService.check_duplicate(session, case, case.id, train=train)
        except HTTPException as exc:
            if exc.status_code != 409:
                raise
            raise CaseValidationError("revision", str(exc.detail)) from exc
        case.supplier_id = inherited_equipment_value(leaf, equipment, "supplier_id")
        return True

    @staticmethod
    async def check_duplicate(session, data, case_id=None, *, train=None):
        """Не допускает повторный поездной случай, включая одновременное сохранение"""
        key = json.dumps(
            [
                "train-duplicate",
                str(data.fault_date),
                data.passport_id,
                data.mileage,
                data.malfunction_id,
            ],
            ensure_ascii=False,
        )
        await session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": key},
        )
        selected_train = data.train if train is None else train
        # Паспортные номера заполняются сервером позже, а ключ учитывает экземпляр
        # установки. Их точную проверку выполняет PassportCaseService.
        if selected_train.passport_node_ids:
            return
        statement = (
            select(Case, TrainCaseDetails)
            .join(
                TrainCaseDetails,
                TrainCaseDetails.case_id == Case.id,
            )
            .where(
                Case.direction == "train",
                Case.passport_id == data.passport_id,
                Case.fault_date == data.fault_date,
                Case.malfunction_id == data.malfunction_id,
                Case.mileage.is_not_distinct_from(data.mileage),
            )
        )
        if case_id is not None:
            statement = statement.where(Case.id != case_id)
        identity = TrainCaseService.duplicate_equipment_identity(
            data, selected_train
        )
        for existing, existing_train in (await session.execute(statement)).all():
            if (
                TrainCaseService.duplicate_equipment_identity(existing, existing_train)
                == identity
            ):
                raise HTTPException(409, "Такой поездной случай уже существует")

    @staticmethod
    @transactional
    async def save(session, data, user, case_id=None, *, lease_token=None):
        """Атомарно сохраняет общую запись, поездные поля и документы с проверкой версии"""
        case = await TrainCaseService._lock_case_for_save(
            session, data, user, case_id, lease_token
        )
        target_user_id = await TrainCaseService._validate_save_owner(
            session, data, user, case
        )
        await session.execute(
            select(ProductPassport.id)
            .where(ProductPassport.id == data.passport_id)
            .with_for_update()
        )
        previous = await session.get(TrainCaseDetails, case.id) if case else None
        if case is not None and previous is None:
            raise HTTPException(409, "В записи отсутствуют данные электропоезда")
        previous_manual = (case.manual_faulty_items or []) if case else []
        if case and data.manual_faulty_items is None and previous_manual:
            data = type(data).model_validate({
                **data.model_dump(),
                "manual_faulty_items": previous_manual,
            })
        passport, supplier, new_supplier = await TrainCaseValidationService.validate(
            session, data, (case, previous) if case and previous else None
        )
        values = data.model_dump(exclude=COMMON_EXCLUDE)
        CaseDataService.summarize_manual_faulty_items(
            values, values["manual_faulty_items"] or [], previous_manual
        )
        await TrainCaseService.check_duplicate(
            session, data.model_copy(update=values), case_id
        )
        for quantity, selected in (
            ("element_quantity", data.train.element_id),
            (
                "new_component_quantity",
                data.train.new_equipment_id or data.train.new_component_id,
            ),
            ("new_element_quantity", data.train.new_element_id),
        ):
            if not selected:
                values[quantity] = None
        if case is None:
            case = Case(
                direction="train",
                user_id=target_user_id,
                created_by_id=user.id,
                created_by_name=user.full_name,
                date_recorded=datetime.now(timezone.utc),
                revision=1,
                warranty_work=WarrantyWork(),
                waybill_doc=WaybillDoc(),
                **values
            )
            session.add(case)
            await session.flush()
            extension = TrainCaseDetails(case_id=case.id)
            session.add(extension)
        else:
            # До пересчёта выбора не проверяем новый пробег/дату со старым ключом
            # экземпляров. Строка случая и паспорт уже заблокированы транзакцией.
            case.passport_selection_key = None
            for k, v in values.items():
                setattr(case, k, v)
            extension = previous
        case.user_id = target_user_id
        case.supplier_id = supplier
        case.new_supplier_id = new_supplier
        for k, v in data.train.model_dump().items():
            setattr(extension, k, v)
        extension.train_number = passport.product_number
        await TrainCaseService._save_documents(session, case, data)
        await PassportCaseService.sync_case(
            session,
            case,
            user,
            links=(
                [link.model_dump() for link in data.passport_links]
                if data.passport_links is not None
                else None
            ),
            installed=(
                [item.model_dump() for item in data.replacement_items]
                if data.replacement_items is not None
                else None
            ),
            expected_revision=data.expected_revision if case_id is not None else None,
            train_details=extension,
        )
        if case_id is not None:
            case.revision += 1
        CaseLockService.clear(case)
        await session.flush()
        await apply_case_notes(session, user, case.id, data)
        await notify_case_change(session, case.direction)
        return await TrainCaseService.get(session, case.id, user)

    @staticmethod
    async def _lock_case_for_save(session, data, user, case_id, lease_token):
        case = None
        if case_id is not None:
            case = await session.scalar(
                select(Case)
                .where(Case.id == case_id, Case.direction == "train")
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            if not case:
                raise HTTPException(404, "Случай не найден")
            if not await TrainCaseService.can_edit(session, user, case.user_id):
                raise HTTPException(403, "Недостаточно прав")
            CaseLockService.validate_save(
                case, user.id, lease_token, data.expected_revision
            )
        elif not await TrainCaseService.can_edit(session, user, user.id):
            raise HTTPException(403, "Недостаточно прав")
        return case

    @staticmethod
    async def _validate_save_owner(session, data, user, case):
        target_user_id = data.user_id or (case.user_id if case else user.id)
        if (
            target_user_id != (case.user_id if case else user.id)
            and user.role != "superadmin"
        ):
            raise HTTPException(403, "Только администратор может менять ответственного")
        if case is None or target_user_id != case.user_id:
            try:
                await UserAccessService.validate_case_owner(
                    session, target_user_id, "train"
                )
            except ValueError as error:
                raise HTTPException(422, str(error)) from error
        target_user = await session.get(User, target_user_id)
        if not target_user or not target_user.is_active:
            raise HTTPException(422, "Выберите действующего пользователя")
        return target_user_id

    @staticmethod
    async def _save_documents(session, case, data):
        warranty = await session.scalar(
            select(WarrantyWork).where(WarrantyWork.case_id == case.id)
        )
        waybill = await session.scalar(
            select(WaybillDoc).where(WaybillDoc.case_id == case.id)
        )
        if warranty is None:
            warranty = WarrantyWork(case_id=case.id)
            session.add(warranty)
        if waybill is None:
            waybill = WaybillDoc(case_id=case.id)
            session.add(waybill)
        for obj, source in (
            (warranty, data.warranty_work),
            (waybill, data.waybill_doc),
        ):
            for k, v in source.model_dump().items():
                setattr(obj, k, v)
