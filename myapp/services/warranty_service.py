from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from myapp.services import CaseValidationError
from myapp.services.case_lock_service import lock_case_for_change
from myapp.models.warranty_work import WarrantyWork, NotificationSummary
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.user import User
from myapp.schemas.warranty import WarrantyWorkBase
from myapp.validators.case_write import validate_warranty_dates, validate_warranty_research
from myapp.database.transactional import transactional
from myapp.services.case_events import notify_case_change
from myapp.database.query_builders.query_case_builders import load_warranty_relations


class WarrantyService:
    _TRAIN_NOTIFICATION_NAMES = frozenset({
        "Командировать представителя", "Командировать представителя в депо",
        "Не требуется", "Негарантийный (по сроку)",
    })

    TRAIN_UNSUPPORTED_FIELDS = (
        "re_notification_number",
        "re_notification_date",
        "research_document",
        "research_status_id",
        "investigation_reason_id",
    )
    _TRAIN_UNSUPPORTED_RESPONSE_IDS = (5, 12, 14)
    _TRAIN_UNSUPPORTED_DECISION_IDS = (2, 10)

    @staticmethod
    def filter_train_references(references):
        """Оставляет разрешённые поездные варианты без удаления справочников"""
        allowed_names = WarrantyService._TRAIN_NOTIFICATION_NAMES
        return {
            **references,
            "notification_summaries": [
                item
                for item in references.get("notification_summaries", [])
                if item["name"] in allowed_names
            ],
            "response_summaries": [
                item
                for item in references.get("response_summaries", [])
                if item["id"] not in WarrantyService._TRAIN_UNSUPPORTED_RESPONSE_IDS
            ],
            "decision_summaries": [
                item
                for item in references.get("decision_summaries", [])
                if item["id"] not in WarrantyService._TRAIN_UNSUPPORTED_DECISION_IDS
            ],
        }

    @staticmethod
    async def validate_train_summaries(session, data):
        """Запрещает скрытые значения при любом сохранении поездной рекламации"""
        if data.response_summary_id in WarrantyService._TRAIN_UNSUPPORTED_RESPONSE_IDS:
            raise CaseValidationError(
                "response_summary_id", "Этот ответ поставщика недоступен для поездов"
            )
        if data.decision_summary_id in WarrantyService._TRAIN_UNSUPPORTED_DECISION_IDS:
            raise CaseValidationError(
                "decision_summary_id", "Это решение недоступно для поездов"
            )
        if data.notification_summary_id is not None:
            item = await session.get(NotificationSummary, data.notification_summary_id)
            if item is None or item.notification_summary_name not in WarrantyService._TRAIN_NOTIFICATION_NAMES:
                raise CaseValidationError(
                    "notification_summary_id",
                    "Это содержание уведомления недоступно для поездов",
                )

    @staticmethod
    async def _get_warranty_work_with_relations(
        case_id: int, session: AsyncSession
    ) -> WarrantyWork | None:
        """Внутренний метод для получения WarrantyWork со связями"""
        stmt = (
            select(WarrantyWork)
            .options(*load_warranty_relations())
            .join(RepairCaseEquipment)
            .where(RepairCaseEquipment.id == case_id)
        )
        result = await session.execute(stmt)

        return result.unique().scalar_one_or_none()

    @staticmethod
    async def get_warranty_by_case(
        session: AsyncSession, case_id: int
    ) -> WarrantyWork | None:
        """Получение данных по рекл. работе"""
        return await WarrantyService._get_warranty_work_with_relations(case_id, session)

    @staticmethod
    @transactional
    async def update_warranty_work(
        session: AsyncSession,
        case_id: int,
        warranty_data: WarrantyWorkBase,
        *,
        expected_revision: int | None = None,
        bump_revision: bool = True,
    ) -> WarrantyWork | None:
        """Обновляет рекламацию с проверкой версии при отдельном сохранении"""
        case = await lock_case_for_change(session, case_id)
        if bump_revision and expected_revision != case.revision:
            raise CaseValidationError(
                "revision", "Случай изменён другим пользователем. Обновите карточку."
            )
        if case.direction == "train":
            await WarrantyService.validate_train_summaries(session, warranty_data)
        if case.direction == "train" and any(
            getattr(warranty_data, field, None)
            for field in WarrantyService.TRAIN_UNSUPPORTED_FIELDS
        ):
            raise CaseValidationError(
                "warranty_work", "Повторное уведомление и акт исследования для поездов не используются"
            )
        warranty_work = await WarrantyService._get_warranty_work_with_relations(
            case_id, session
        )

        validate_warranty_dates(warranty_data, case.fault_date, warranty_work)
        validate_warranty_research(warranty_data, warranty_work)

        if warranty_work is None:
            await session.refresh(case, ["warranty_work"])
            warranty_work = WarrantyWork(case_id=case_id)
            case.warranty_work = warranty_work
            session.add(warranty_work)

        update_data = warranty_data.model_dump(exclude_unset=True)
        for field, value in update_data.items():
            setattr(warranty_work, field, value)

        if bump_revision:
            case.revision += 1
            actor_id = session.info.get("actor_id")
            if case.direction == "loco" and actor_id is not None and update_data and (
                warranty_work in session.new
                or session.is_modified(warranty_work, include_collections=False)
            ):
                actor = await session.get(User, actor_id)
                if actor is not None:
                    case.record_edit(actor)
            await notify_case_change(session, case.direction, case.regional_center_id)
        return warranty_work
