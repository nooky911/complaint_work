import hashlib
import hmac
import json
from contextlib import ExitStack
from datetime import date, datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from fastapi import UploadFile
from sqlalchemy import case, func, literal, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from sqlalchemy.sql.elements import ColumnElement
from sqlalchemy.sql.selectable import Subquery
from starlette.datastructures import Headers

from myapp.constants.case_lock import is_case_lock_active
from myapp.services.user_access_service import UserAccessService
from myapp.config import settings
from myapp.services.case_events import notify_case_change
from myapp.database.query_builders.query_case_builders import numbered_cases
from myapp.database.query_builders.case_selection_queries import (
    STOCK_CASE_COLUMNS,
    case_selection_conditions,
    case_selection_table,
)
from myapp.database.transactional import transactional
from myapp.models.case_files import FileCategory, WaybillDocumentField
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.user import User
from myapp.models.waybill_docs import ShippingProvider
from myapp.services import CaseValidationError
from myapp.services.stock.omega_stock_service import OmegaStockService
from myapp.services.files.upload_service import FileUploadService
from myapp.services.waybill_service import WaybillService
from myapp.schemas.waybill import WaybillDocBase
from myapp.schemas.omega.omega_stock import OmegaStockCaseLinkRequest
from myapp.validators.file_validator import MAX_CASE_SIZE, MAX_FILE_SIZE, SIGNATURES

UPLOAD_BATCH_SIZE = 32


class StockCaseLinkService:
    """Копирует складской документ в существующие поля и вложения случая"""

    FIELDS = {
        "receipts": {"ttn_replacement", "ttn_from_supplier"},
        "inplant": {"ttn_from_rc"},
        "outbound": {"ttn_to_supplier"},
    }
    PROVIDERS = {
        "ttn_to_supplier": "to_supplier_provider_id",
        "ttn_from_supplier": "from_supplier_provider_id",
    }

    @staticmethod
    def require_direction(user, direction):
        """Разрешает привязку только в собственном разделе либо суперадминистратору"""
        if direction not in ("loco", "train"):
            raise ValueError("Неизвестное направление")
        if user.role == "superadmin":
            return
        if user.role != "editor" or user.direction not in (direction, "both"):
            raise PermissionError("В чужом разделе склад доступен только для просмотра")

    @staticmethod
    def access_condition(user: User, direction: str) -> ColumnElement[bool]:
        """Ограничивает выбор владельцем случая и разрешённым напарником"""
        if user.role == "superadmin":
            return true()
        owner = RepairCaseEquipment.user_id == user.id
        if user.role != "editor":
            return literal(False)
        if direction == "loco":
            return UserAccessService.editable_case_condition(user)
        return or_(
            owner,
            RepairCaseEquipment.user_id.in_(UserAccessService.partner_ids(user.id)),
        )

    @classmethod
    def _accessible_case_table(cls, user: User, direction: str) -> Subquery:
        """Проверяет раздел и ограничивает доступ как в дереве оборудования, так и в выдаче"""
        cls.require_direction(user, direction)
        return case_selection_table(direction, lambda: cls.access_condition(user, direction))

    @classmethod
    async def list_cases(
        cls, session, user, filters, offset, limit, selected_ids=None, direction="loco"
    ):
        """Возвращает страницу доступных случаев, размещая выбранные в начале"""
        selected_ids = selected_ids or []
        if len(selected_ids) > 10000 or any(value <= 0 for value in selected_ids):
            raise ValueError("Некорректный список выбранных случаев")
        table = cls._accessible_case_table(user, direction)
        conditions = case_selection_conditions(table, filters)
        ordering = []
        if selected_ids:
            ordering.append(case((table.c.id.in_(selected_ids), 0), else_=1))
        ordering.append(table.c.id.desc())
        total = await session.scalar(
            select(func.count()).select_from(table).where(*conditions)
        )
        items = (
            (
                await session.execute(
                    select(table)
                    .where(*conditions)
                    .order_by(*ordering)
                    .offset(offset)
                    .limit(limit)
                )
            )
            .mappings()
            .all()
        )
        return {"items": [dict(row) for row in items], "total": total}

    @classmethod
    async def filter_options(cls, session, user, column, filters, direction="loco"):
        """Возвращает значения колонки в пределах прав пользователя"""
        if column not in STOCK_CASE_COLUMNS:
            raise ValueError("Неизвестная колонка фильтра")
        table = cls._accessible_case_table(user, direction)
        return list(
            (
                await session.scalars(
                    select(table.c[column])
                    .distinct()
                    .where(*case_selection_conditions(table, filters, column))
                    .order_by(table.c[column])
                )
            ).all()
        )

    @classmethod
    async def _validate(cls, session, kind, data):
        """Проверяет назначение и введённые данные до обращения к складу"""
        if data.related_field not in cls.FIELDS.get(kind, set()):
            raise ValueError(
                "Этот вид складского документа нельзя перенести в выбранный блок"
            )
        if any(case_id <= 0 for case_id in data.case_ids):
            raise ValueError("Некорректный номер случая")
        if not data.number.strip():
            raise ValueError("Укажите номер документа")
        try:
            parsed = date.fromisoformat(data.document_date)
            if len(data.document_date) != 10 or parsed.year < 2000:
                raise ValueError
        except ValueError:
            raise ValueError(
                "Укажите полную дату документа в формате ДД.ММ.ГГГГ"
            ) from None
        provider_field = cls.PROVIDERS.get(data.related_field)
        if provider_field:
            if not data.provider_id or not await session.get(
                ShippingProvider, data.provider_id
            ):
                raise ValueError("Выберите перевозчика / действие")
            if data.related_field == "ttn_from_supplier" and data.provider_id > 5:
                raise ValueError("Это действие недоступно для возврата от поставщика")
        elif data.provider_id is not None:
            raise ValueError("В выбранном блоке нет перевозчика / действия")
        return {
            data.related_field: data.number.strip(),
            f"{data.related_field}_date": parsed,
            **({provider_field: data.provider_id} if provider_field else {}),
        }

    @classmethod
    async def _cases(cls, session, user, ids, lock=False, direction="loco"):
        """Повторно проверяет доступ и блокировки перед изменением случаев"""
        cls.require_direction(user, direction)
        statement = (
            select(RepairCaseEquipment)
            .where(
                RepairCaseEquipment.id.in_(ids),
                RepairCaseEquipment.direction == direction,
                cls.access_condition(user, direction),
            )
            .order_by(RepairCaseEquipment.id)
            .options(
                selectinload(RepairCaseEquipment.waybill_doc),
                selectinload(RepairCaseEquipment.files),
            )
            .execution_options(populate_existing=True)
        )
        if lock:
            statement = statement.with_for_update()
        cases = list((await session.scalars(statement)).all())
        if {c.id for c in cases} != set(ids):
            raise PermissionError(
                "Часть выбранных случаев удалена или недоступна для изменения"
            )
        now = datetime.now(timezone.utc)
        for c in cases:
            if is_case_lock_active(c, now):
                raise CaseValidationError(
                    "revision",
                    "Один из случаев сейчас редактируется. Завершите редактирование и повторите привязку",
                )
        return cases

    @classmethod
    async def _preview(
        cls, session: AsyncSession, user, data, cases, files, values, kind, document_id
    ):
        """Сохраняет в подписи проверенные данные без отдельной таблицы привязок"""
        numbered = numbered_cases(data.direction)
        numbers = dict(
            (
                await session.execute(
                    select(numbered).where(numbered.c.id.in_([c.id for c in cases]))
                )
            ).all()
        )
        existing = []
        snapshot = []
        for c in cases:
            old = {key: getattr(c.waybill_doc, key, None) for key in values}
            attached = sorted(
                f.id
                for f in c.files
                if f.category == FileCategory.waybill
                and f.related_field == data.related_field
            )
            snapshot.append([c.id, c.user_id, c.revision, old, attached])
            if any(v is not None and v != "" for v in old.values()) or attached:
                provider_field = cls.PROVIDERS.get(data.related_field)
                provider: ShippingProvider | None = (
                    await session.get(ShippingProvider, old[provider_field])
                    if provider_field and old[provider_field]
                    else None
                )
                existing.append(
                    {
                        "id": c.id,
                        "display_number": numbers[c.id],
                        "number": old[data.related_field],
                        "document_date": old[f"{data.related_field}_date"],
                        "provider": provider.name if provider is not None else None,
                        "file_count": len(attached),
                    }
                )
        content = json.dumps(
            [
                user.id,
                data.direction,
                kind,
                document_id,
                values,
                snapshot,
                sorted(f["id"] for f in files),
            ],
            default=str,
            sort_keys=True,
        ).encode()
        token = hmac.new(
            settings.SECRET_KEY.encode(), content, hashlib.sha256
        ).hexdigest()
        return {
            "token": token,
            "existing": existing,
            "case_count": len(cases),
            "file_count": len(files),
        }

    @classmethod
    async def preview(cls, session, user, kind, document_id, data):
        """Показывает заполненные блоки до подтверждения замены"""
        values = await cls._validate(session, kind, data)
        cases = await cls._cases(session, user, data.case_ids, direction=data.direction)
        files = await OmegaStockService().list_files(kind, document_id)
        if files is None:
            raise FileNotFoundError("Складской документ не найден")
        return await cls._preview(
            session, user, data, cases, files, values, kind, document_id
        )

    @staticmethod
    def _upload(file_id, stream):
        """Определяет имя по сигнатуре; содержимое проверит общий сервис загрузки"""
        header = stream.read(8)
        stream.seek(0)
        for suffix, mime in (
            ("pdf", "application/pdf"),
            ("png", "image/png"),
            ("jpg", "image/jpeg"),
            ("msg", "application/vnd.ms-outlook"),
        ):
            if header.startswith(SIGNATURES[suffix]):
                break
        else:
            # Текстовые письма допускаются только после проверки почтовых заголовков.
            suffix, mime = "eml", "message/rfc822"
        return UploadFile(
            stream,
            filename=f"omega-{file_id}.{suffix}",
            headers=Headers({"content-type": mime}),
        )

    @staticmethod
    def _check_confirmation(data: OmegaStockCaseLinkRequest, preview: dict) -> None:
        """Проверяет актуальность подтверждения и разрешение на замену данных"""
        if not data.preview_token or not hmac.compare_digest(
            data.preview_token.encode(), preview["token"].encode()
        ):
            raise CaseValidationError(
                "revision", "Данные изменились. Проверьте перенос ещё раз"
            )
        if preview["existing"] and not data.confirm_overwrite:
            raise CaseValidationError(
                "revision", "Подтвердите замену заполненных данных"
            )

    @staticmethod
    async def _stage_files(stock, kind, document_id, files, directory):
        """Скачивает один экземпляр каждого вложения до блокировки случаев"""
        staged = []
        remaining = MAX_CASE_SIZE
        for index, file in enumerate(files):
            target = directory / str(index)
            size = await stock.get_file(
                kind,
                document_id,
                file["id"],
                target,
                max_size=min(MAX_FILE_SIZE, remaining),
            )
            if size is None:
                raise FileNotFoundError(
                    "Один из файлов склада недоступен. Перенос отменён"
                )
            remaining -= size
            staged.append((file["id"], target))
        return staged

    @classmethod
    async def _attach_files(cls, session, repair_case: RepairCaseEquipment, field, staged):
        """Повторно открывает файлы для каждого случая, ограничивая число дескрипторов"""
        existing_ids = {file.id for file in repair_case.files}
        added = 0
        for start in range(0, len(staged), UPLOAD_BATCH_SIZE):
            with ExitStack() as stack:
                uploads = [
                    cls._upload(file_id, stack.enter_context(path.open("rb")))
                    for file_id, path in staged[start : start + UPLOAD_BATCH_SIZE]
                ]
                records = await FileUploadService.upload_files(
                    session,
                    repair_case.id,
                    FileCategory.waybill,
                    uploads,
                    WaybillDocumentField(field),
                    skip_existing=True,
                    notify=False,
                )
            added += sum(record.id not in existing_ids for record in records)
        return added

    @classmethod
    @transactional
    async def apply(cls, session, user, kind, document_id, data):
        """Сохраняет ТТН, файлы и сигнал об изменениях одной транзакцией"""
        values = await cls._validate(session, kind, data)
        cases = await cls._cases(session, user, data.case_ids, direction=data.direction)
        stock = OmegaStockService()
        files = await stock.list_files(kind, document_id)
        if files is None:
            raise FileNotFoundError("Складской документ не найден")
        initial = await cls._preview(
            session, user, data, cases, files, values, kind, document_id
        )
        cls._check_confirmation(data, initial)
        added = 0
        with TemporaryDirectory(prefix="omega-link-") as directory:
            staged = await cls._stage_files(
                stock, kind, document_id, files, Path(directory)
            )
            cases = await cls._cases(
                session, user, data.case_ids, lock=True, direction=data.direction
            )
            preview = await cls._preview(
                session, user, data, cases, files, values, kind, document_id
            )
            cls._check_confirmation(data, preview)
            for c in cases:
                file_count = await cls._attach_files(session, c, data.related_field, staged)
                added += file_count
                waybill = await WaybillService.update_waybill_doc(
                    session, c.id, WaybillDocBase(**values)
                )
                if data.direction == "loco" and (
                    file_count or (waybill is not None and (
                        waybill in session.new or session.is_modified(waybill, include_collections=False)
                    ))
                ):
                    c.record_edit(user)
                c.revision += 1
        await session.flush()
        await notify_case_change(
            session, data.direction, *(c.regional_center_id for c in cases)
        )
        return {"case_count": len(cases), "added_files": added}
