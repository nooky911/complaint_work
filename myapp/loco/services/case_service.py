import json
from datetime import datetime, timezone
from uuid import UUID
from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from myapp.database.query_builders.query_case_builders import load_detail_relations
from myapp.database.transactional import transactional
from myapp.services.case_events import notify_case_change
from myapp.services.case_lock_service import CaseLockService, require_case_editor
from myapp.models import WaybillDoc
from myapp.models.product_passports import CasePassportLink
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.user import User
from myapp.models.warranty_work import WarrantyWork
from myapp.schemas.case_tasks import CaseNoteFields
from myapp.schemas.cases import CaseCreate, CaseUpdate
from myapp.schemas.warranty import WarrantyWorkBase
from myapp.validators.case_write import (
    validate_case_write, validate_warranty_dates, validate_warranty_research,
)
from myapp.services import CaseValidationError
from myapp.services.case_status_service import CaseStatusService
from myapp.loco.services.equipment_service import EquipmentService
from myapp.services.passports.passport_case_service import PassportCaseService
from myapp.loco.services.case_data_service import LocoCaseDataService
from myapp.services.case_data_service import CaseDataService
from myapp.services.warranty_service import WarrantyService
from myapp.services.user_access_service import UserAccessService
from myapp.services.personal_account.case_tasks import apply_case_notes
from myapp.services.waybill_service import WaybillService


class LocoCaseService:
    """Создание, изменение и чтение локомотивных случаев"""

    @staticmethod
    async def _get_case_with_relations(
        session: AsyncSession, case_id: int
    ) -> RepairCaseEquipment | None:
        """Внутренний метод для загрузки случая со всеми связями"""
        case = await CaseStatusService.get_case_with_status(
            session, case_id, load_detail_relations
        )
        return await PassportCaseService.case_details(session, case) if case else None

    @staticmethod
    async def get_case(
        session: AsyncSession, case_id: int
    ) -> RepairCaseEquipment | None:
        """Получение подробного случая"""
        return await LocoCaseService._get_case_with_relations(session, case_id)

    @staticmethod
    @transactional
    async def create_case(
        session: AsyncSession,
        case_data: CaseCreate,
        user_id: int,
        actor_id: int | None = None,
    ) -> RepairCaseEquipment:
        """Создание случая"""

        case_creation_data = case_data.model_dump(
            exclude={
                "warranty_work",
                "user_id",
                "waybill_doc",
                "passport_links",
                "replacement_items",
                "expected_revision",
            }
        )
        LocoCaseDataService.prepare_manual_faulty_items(case_creation_data)
        # Для ручных позиций по секциям проверяем рассчитанное количество,
        # а не устаревшее сводное значение из формы.
        manual_quantities = {
            field: case_creation_data[field]
            for field in {
                f"{item.role}_quantity" for item in case_data.manual_faulty_items or []
            }
        }
        validate_case_write(case_data.model_copy(update=manual_quantities))
        if case_data.warranty_work is not None:
            validate_warranty_research(case_data.warranty_work)

        try:
            owner = await UserAccessService.validate_case_owner(session, user_id, "loco", lock=True)
        except ValueError as error:
            raise CaseValidationError("user_id", str(error)) from error
        LocoCaseDataService.normalize_optional_quantities(case_creation_data)
        LocoCaseDataService.normalize_installed_serials(case_creation_data)
        await LocoCaseDataService.prepare_locomotive(session, case_creation_data)

        # Разделение данных
        warranty_work_data = (
            case_data.warranty_work.model_dump(exclude_unset=True)
            if case_data.warranty_work
            else {}
        )
        waybill_doc_data = (
            case_data.waybill_doc.model_dump(exclude_unset=True)
            if case_data.waybill_doc
            else {}
        )

        # Создание RepairCaseEquipment только с его собственными полями
        case = RepairCaseEquipment(**case_creation_data)
        case.date_recorded = datetime.now(timezone.utc)
        case.user_id = user_id
        case.edit_team_id = getattr(owner, "edit_team_id", None)
        actor = await session.get(User, actor_id or user_id)
        case.created_by_id = actor.id
        case.created_by_name = actor.full_name or actor.login

        # Создание WarrantyWork и привязывание как ORM-объект
        new_warranty_work = WarrantyWork(**warranty_work_data)
        case.warranty_work = new_warranty_work

        # Создание WaybillsDoc и привязывание как ORM-объект
        new_waybill_doc = WaybillDoc(**waybill_doc_data)
        case.waybill_doc = new_waybill_doc

        # Пересчет supplier_id
        start_eq_id = case.element_equipment_id or case.component_equipment_id
        case.supplier_id = await EquipmentService.resolve_supplier(
            session,
            equipment_id=start_eq_id,
            locomotive_number=case.locomotive_number,
            locomotive_model_id=case.locomotive_model_id,
        )
        new_eq_id = case.new_element_equipment_id or case.new_component_equipment_id
        case.new_supplier_id = await EquipmentService.resolve_supplier(
            session,
            equipment_id=new_eq_id,
            locomotive_number=case.locomotive_number,
            locomotive_model_id=case.locomotive_model_id,
        )

        session.add(case)
        await session.flush()

        await PassportCaseService.sync_case(
            session,
            case,
            actor,
            links=[x.model_dump() for x in (case_data.passport_links or [])],
            installed=[x.model_dump() for x in (case_data.replacement_items or [])],
        )
        # Проверка на точный дубликат перед созданием
        await LocoCaseService._check_duplicate(session, case)

        # Получаем объект со всеми связями и вычисленным статусом
        created_case = await LocoCaseService._get_case_with_relations(session, case.id)
        await notify_case_change(session, case.direction, case.regional_center_id)
        return created_case

    @staticmethod
    @transactional
    async def update_case(
        session: AsyncSession,
        case_id: int,
        case_data: CaseUpdate,
        current_user_id: int | None = None,
        *,
        lease_token: UUID | None = None,
    ) -> RepairCaseEquipment | None:
        """Обновление случая и автоматическое определение обоих поставщиков"""
        validate_case_write(case_data)
        case = await session.scalar(
            select(RepairCaseEquipment)
            .where(RepairCaseEquipment.id == case_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if not case:
            return None

        CaseLockService.validate_save(
            case,
            current_user_id,
            lease_token,
            case_data.expected_revision,
            allow_missing_revision=True,
        )
        update_data = case_data.model_dump(
            exclude_unset=True,
            exclude={
                "warranty_work",
                "waybill_doc",
                "passport_links",
                "replacement_items",
                "expected_revision",
                *CaseNoteFields.model_fields,
            },
        )
        actor = (
            await require_case_editor(session, case, current_user_id)
            if current_user_id is not None
            else await session.get(User, case.user_id)
        )
        if "fault_date" in update_data or case_data.warranty_work is not None:
            warranty = await WarrantyService.get_warranty_by_case(session, case_id)
            validate_warranty_dates(
                case_data.warranty_work or WarrantyWorkBase(),
                update_data.get("fault_date", case.fault_date),
                warranty,
                validate_existing="fault_date" in update_data,
            )
        old_center_id = case.regional_center_id
        old_duplicate_identity = LocoCaseService._duplicate_identity(case)
        await LocoCaseService._prepare_update_equipment(session, case_id, case, update_data)

        owner_changed = await LocoCaseService._apply_owner_update(
            session, case, update_data, current_user_id, actor
        )

        await LocoCaseService._resolve_update_suppliers(session, case, update_data)

        # Обновляем поля
        LocoCaseDataService.normalize_installed_serials(update_data, case)
        case_changed = owner_changed or any(
            getattr(case, field) != value for field, value in update_data.items()
        )
        for field, value in update_data.items():
            setattr(case, field, value)

        await session.flush()

        passport_changed = await LocoCaseService._sync_update_passport(
            session, case, actor, case_data, update_data
        )
        if old_duplicate_identity != LocoCaseService._duplicate_identity(case):
            await LocoCaseService._check_duplicate(session, case)
        case.revision += 1

        case_changed = await LocoCaseService._update_case_documents(
            session, case_id, case_data, case_changed
        )

        if current_user_id is not None and (case_changed or passport_changed):
            case.record_edit(actor)

        # Сброс блокировки при успешном сохранении
        CaseLockService.clear(case)

        if current_user_id is not None:
            await apply_case_notes(session, actor, case.id, case_data)
        await notify_case_change(session, case.direction, old_center_id, case.regional_center_id)
        return await LocoCaseService._get_case_with_relations(session, case.id)

    @staticmethod
    async def _prepare_update_equipment(
        session: AsyncSession,
        case_id: int,
        case: RepairCaseEquipment,
        update_data: dict,
    ) -> None:
        """Подготавливает оборудование и не допускает смену паспорта со связями"""
        LocoCaseDataService.normalize_optional_quantities(update_data, case)
        old_passport_id = case.passport_id
        await LocoCaseDataService.prepare_locomotive(session, update_data, case)
        LocoCaseDataService.prepare_manual_faulty_items(update_data, case)
        if update_data.get("passport_id", old_passport_id) != old_passport_id:
            existing_links = (
                await session.scalars(
                    select(CasePassportLink).where(CasePassportLink.case_id == case_id)
                )
            ).first()
            if existing_links:
                raise CaseValidationError(
                    "passport_id",
                    "У случая есть паспортные связи. Смена локомотива требует отдельного переноса связей.",
                )

    @staticmethod
    async def _apply_owner_update(
        session: AsyncSession,
        case: RepairCaseEquipment,
        update_data: dict,
        current_user_id: int | None,
        actor,
    ) -> bool:
        """Меняет ответственного только при явном запросе администратора"""
        # Техническая привязка не меняется от сохранения другим членом команды.
        # Менять владельца явно по-прежнему может только администратор.
        owner_changed = False
        if "user_id" in update_data:
            target_owner = update_data.pop("user_id")
            if not target_owner:
                raise CaseValidationError(
                    "user_id", "Выберите ответственного своего раздела"
                )
            if target_owner != case.user_id:
                if current_user_id is None or actor.role != "superadmin":
                    raise HTTPException(403, "Только superadmin может менять владельца случая")
                try:
                    owner = await UserAccessService.validate_case_owner(session, target_owner, "loco")
                except ValueError as error:
                    raise CaseValidationError("user_id", str(error)) from error
                if case.edit_team_id is None:
                    case.edit_team_id = owner.edit_team_id
                case.user_id = target_owner
                owner_changed = True
        return owner_changed

    @staticmethod
    async def _resolve_update_suppliers(
        session: AsyncSession, case: RepairCaseEquipment, update_data: dict
    ) -> None:
        """Обновляет поставщиков неисправного и установленного оборудования"""
        new_eq_changed = "new_component_equipment_id" in update_data
        new_el_changed = "new_element_equipment_id" in update_data
        loco_num_changed = "locomotive_number" in update_data
        loco_model_changed = "locomotive_model_id" in update_data
        locomotive_number = update_data.get("locomotive_number", case.locomotive_number)
        locomotive_model_id = update_data.get(
            "locomotive_model_id", case.locomotive_model_id
        )

        # Справочник мог измениться без смены оборудования в самом случае
        current_el_id = update_data.get("element_equipment_id", case.element_equipment_id)
        current_comp_id = update_data.get(
            "component_equipment_id", case.component_equipment_id
        )
        update_data["supplier_id"] = await EquipmentService.resolve_supplier(
            session,
            equipment_id=current_el_id or current_comp_id,
            locomotive_number=locomotive_number,
            locomotive_model_id=locomotive_model_id,
        )

        if new_eq_changed or new_el_changed or loco_num_changed or loco_model_changed:
            new_el_id = update_data.get(
                "new_element_equipment_id", case.new_element_equipment_id
            )
            new_comp_id = update_data.get(
                "new_component_equipment_id", case.new_component_equipment_id
            )
            update_data["new_supplier_id"] = await EquipmentService.resolve_supplier(
                session,
                equipment_id=new_el_id or new_comp_id,
                locomotive_number=locomotive_number,
                locomotive_model_id=locomotive_model_id,
            )

    @staticmethod
    async def _sync_update_passport(
        session: AsyncSession,
        case: RepairCaseEquipment,
        actor: User | None,
        case_data: CaseUpdate,
        update_data: dict,
    ) -> bool | None:
        """Проверяет и синхронизирует выбранные паспортные позиции"""
        relevant = {
            "fault_date",
            "section_mask",
            "component_equipment_id",
            "element_equipment_id",
            "repair_type_id",
            "malfunction_id",
            "component_serial_number_new",
            "element_serial_number_new",
            "component_manufacture_date_new",
            "element_manufacture_date_new",
        }
        linked_roles = set(
            (
                await session.scalars(
                    select(CasePassportLink.role).where(
                        CasePassportLink.case_id == case.id
                    )
                )
            ).all()
        )
        has_links = bool(linked_roles)
        if has_links and case_data.expected_revision is None:
            raise CaseValidationError(
                "revision", "Для сохранения связанных позиций обновите карточку случая"
            )
        protected = {
            f"{role}_{kind}_old"
            for role in linked_roles
            for kind in ("serial_number", "manufacture_date")
        }
        protected |= {f"{role}_quantity" for role in linked_roles}
        if (
            has_links
            and case_data.passport_links is None
            and protected.intersection(update_data)
        ):
            raise CaseValidationError(
                "passport_links",
                "Номера, даты и количество снятого оборудования определяются выбором паспортных позиций",
            )
        passport_changed = await PassportCaseService.sync_case(
            session,
            case,
            actor,
            links=(
                [x.model_dump() for x in case_data.passport_links]
                if case_data.passport_links is not None
                else None
            ),
            installed=(
                [x.model_dump() for x in case_data.replacement_items]
                if case_data.replacement_items is not None
                else None
            ),
            expected_revision=case_data.expected_revision,
            force=bool(
                has_links
                and (
                    relevant.intersection(update_data)
                    or case_data.replacement_items is not None
                )
            ),
        )
        return passport_changed

    @staticmethod
    async def _update_case_documents(
        session: AsyncSession, case_id: int, case_data: CaseUpdate, case_changed: bool
    ) -> bool:
        """Сохраняет рекламацию и ТТН, учитывая их изменения"""
        # Обновление WarrantyWork
        if case_data.warranty_work and case_data.warranty_work.model_fields_set:
            warranty = await WarrantyService.update_warranty_work(
                session, case_id, case_data.warranty_work, bump_revision=False
            )
            case_changed |= bool(warranty is not None and (
                warranty in session.new or session.is_modified(warranty, include_collections=False)
            ))

        # Обновление WaybillDoc
        if case_data.waybill_doc and case_data.waybill_doc.model_fields_set:
            waybill = await WaybillService.update_waybill_doc(
                session, case_id, case_data.waybill_doc
            )
            case_changed |= bool(waybill is not None and (
                waybill in session.new or session.is_modified(waybill, include_collections=False)
            ))
        return case_changed

    @staticmethod
    async def _check_duplicate(session, case):
        """Проверяет точный дубликат с учётом выбранных экземпляров"""
        identity = LocoCaseService._duplicate_identity(case)
        await session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": json.dumps(identity, default=str, sort_keys=True)},
        )
        model = RepairCaseEquipment
        # У сохранённых ручных номеров могут отличаться порядок, регистр и пробелы.
        # Фильтруем в БД по остальному ключу, нормализуем только номера кандидатов.
        serials = {
            field: identity.pop(field)
            for field in ("component_serial_number_old", "element_serial_number_old")
            if field in identity
        }
        stmt = select(model.id).where(
            model.id != case.id,
            *(getattr(model, field) == value for field, value in identity.items()),
        )
        if serials:
            rows = await session.execute(stmt.with_only_columns(*(getattr(model, f) for f in serials)))
            duplicate = any(
                all(CaseDataService.duplicate_serials(value) == expected
                    for value, expected in zip(row, serials.values()))
                for row in rows
            )
        else:
            duplicate = await session.scalar(stmt.limit(1)) is not None
        if duplicate:
            raise CaseValidationError("duplicate", "Такой случай уже существует")

    @staticmethod
    def _duplicate_identity(case):
        """Единый ключ поиска дубля, блокировки и проверки изменений"""
        identity = dict(
            direction="loco", fault_date=case.fault_date, mileage=case.mileage,
            malfunction_id=case.malfunction_id, passport_selection_key=case.passport_selection_key,
        )
        if case.passport_selection_key:
            identity["passport_id"] = case.passport_id
        else:
            identity.update(
                locomotive_model_id=case.locomotive_model_id,
                locomotive_number=case.locomotive_number,
                component_equipment_id=case.component_equipment_id,
                element_equipment_id=case.element_equipment_id,
                component_serial_number_old=CaseDataService.duplicate_serials(case.component_serial_number_old),
                element_serial_number_old=CaseDataService.duplicate_serials(case.element_serial_number_old),
            )
        return identity
