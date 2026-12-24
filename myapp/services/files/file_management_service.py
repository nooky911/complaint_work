import asyncio
from pathlib import Path
from fastapi import HTTPException
from sqlalchemy import delete, func, select, text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession

from myapp.services.case_events import notify_case_change
from myapp.services.case_lock_service import lock_case_for_change
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.database.base import async_session_maker
from myapp.database.transactional import transactional
from myapp.models.case_files import (
    CaseFile,
    FileCategory,
    WarrantyDocumentField,
    WaybillDocumentField,
)
from myapp.schemas.files import FileInfo
from myapp.services.storage_service import StorageService
from myapp.validators.file_validator import FileValidator, HEADER_SIZE, MAX_CASE_SIZE


class FileManagementService:
    """Сервис для управления файлами"""

    @staticmethod
    async def get_file_by_id(session: AsyncSession, file_id: int) -> CaseFile | None:
        """Получить файл по ID"""
        stmt = select(CaseFile).where(CaseFile.id == file_id)
        result = await session.execute(stmt)

        return result.scalar_one_or_none()

    @staticmethod
    async def ensure_case_capacity(session: AsyncSession, case_id: int, added: int) -> None:
        """Считает все категории под блокировкой целевого случая"""
        stmt = select(func.sum(CaseFile.size_bytes)).where(CaseFile.case_id == case_id)
        if (await session.scalar(stmt) or 0) + added > MAX_CASE_SIZE:
            raise ValueError(
                f"Превышен общий лимит размера для случая ({MAX_CASE_SIZE // (1024 * 1024)} МБ)"
            )

    @staticmethod
    async def lock_path(session: AsyncSession, file_path: str) -> None:
        """Сериализует операции по физическому пути, включая разные ссылки на него"""
        await session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": f"case-file:{file_path}"},
        )

    @staticmethod
    async def _lock_file(session: AsyncSession, source: CaseFile) -> CaseFile | None:
        """Снова проверяет исходную запись под общей блокировкой"""
        await FileManagementService.lock_path(session, source.file_path)
        # Пока ожидали блокировку, последняя ссылка могла исчезнуть.
        return await session.scalar(
            select(CaseFile)
            .where(
                CaseFile.id == source.id,
                CaseFile.case_id == source.case_id,
                CaseFile.file_path == source.file_path,
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        )

    @staticmethod
    @transactional
    async def delete_file(session: AsyncSession, file_id: int, *, notify: bool = True) -> int:
        """Удаляет ссылку, сохраняет общие данные и уведомляет об отдельном изменении"""

        case_file = await FileManagementService.get_file_by_id(session, file_id)
        if not case_file:
            return 0

        case = await lock_case_for_change(session, case_file.case_id)
        case_file = await FileManagementService._lock_file(session, case_file)
        if not case_file:
            return 0

        stmt = (
            select(func.count())
            .select_from(CaseFile)
            .where(CaseFile.file_path == case_file.file_path)
        )
        usage_count = await session.execute(stmt)
        count = usage_count.scalar() or 0

        delete_stmt = delete(CaseFile).where(CaseFile.id == file_id).returning(CaseFile.id)
        if await session.scalar(delete_stmt) is None:
            return 0
        await session.flush()

        if count <= 1:
            FileManagementService.schedule_cleanup(session, case_file)
        if notify:
            await notify_case_change(session, case.direction, case.regional_center_id)
        return 1

    @staticmethod
    def schedule_cleanup(
        session: AsyncSession, record: CaseFile, *, after_rollback: bool = False
    ) -> None:
        """Удаляет байты лишь после проверки ссылок в отдельной транзакции"""
        file_path = record.file_path
        full_path = StorageService.get_full_path(record)
        bind = session.bind

        async def delete_unused_file():
            async with async_session_maker() as check:
                # После RELEASE SAVEPOINT блокировка остаётся у внешней транзакции.
                # Повторный захват с другой сессии тогда заблокирует сам себя.
                held_by_outer = (
                    not after_rollback
                    and isinstance(bind, AsyncConnection)
                    and bind.in_transaction()
                )
                if not held_by_outer:
                    await FileManagementService.lock_path(check, file_path)
                remaining = await check.scalar(
                    select(CaseFile.id).where(CaseFile.file_path == file_path).limit(1)
                )
                if remaining is None:
                    await asyncio.to_thread(full_path.unlink, missing_ok=True)

        event = "after_rollback" if after_rollback else "after_commit"
        session.info.setdefault(event, []).append(delete_unused_file)

    @staticmethod
    async def search_unique_files(
        session: AsyncSession,
        category: FileCategory,
        related_field: str | None = None,
        search_query: str | None = None,
        limit: int = 50,
        direction: str = "loco",
    ) -> list[CaseFile]:
        """Поиск уникальных файлов для выбора"""

        stmt = (
            select(CaseFile)
            .join(RepairCaseEquipment, RepairCaseEquipment.id == CaseFile.case_id)
            .distinct(CaseFile.file_path)
        )

        conditions = [
            CaseFile.category == category,
            RepairCaseEquipment.direction == direction,
        ]
        if related_field:
            conditions.append(CaseFile.related_field == related_field)

        if search_query:
            conditions.append(CaseFile.original_name.ilike(f"%{search_query}%"))

        stmt = (
            stmt.where(*conditions)
            .order_by(CaseFile.file_path, CaseFile.id.desc())
            .limit(limit)
        )
        result = await session.execute(stmt)
        return list(result.scalars().all())

    @staticmethod
    def _check_stored_file(source: CaseFile) -> None:
        """Не создаёт новую ссылку на утраченный или некорректный файл"""
        path = StorageService.get_full_path(source)
        if not path.is_file():
            raise FileNotFoundError("Исходный файл не найден на диске")
        if path.stat().st_size != source.size_bytes:
            raise ValueError("Размер исходного файла изменился")
        FileValidator.validate_size(source.size_bytes)
        with path.open("rb") as stream:
            FileValidator.validate_content(
                source.original_name, source.mime_type, stream.read(HEADER_SIZE), source.category
            )

    @staticmethod
    @transactional
    async def link_existing_file(
        session: AsyncSession,
        case_id: int,
        existing_file_id: int,
        category: FileCategory,
        related_field: WarrantyDocumentField | WaybillDocumentField | None = None,
    ) -> CaseFile:
        """Создает ссылку на уже существующий файл для нового случая"""

        target = await lock_case_for_change(session, case_id)
        FileValidator.validate_attachment(category, related_field)
        existing_file = await FileManagementService.get_file_by_id(session, existing_file_id)
        if existing_file:
            existing_file = await FileManagementService._lock_file(session, existing_file)
        if not existing_file:
            raise FileNotFoundError("Исходный файл не найден")

        source_direction = await session.scalar(
            select(RepairCaseEquipment.direction).where(
                RepairCaseEquipment.id == existing_file.case_id
            )
        )
        if source_direction is None:
            raise FileNotFoundError("Случай не найден")
        if target.direction != source_direction:
            raise HTTPException(422, "Нельзя привязать файл из другого направления")

        # Первичное и повторное уведомления имеют общий список источников в интерфейсе.
        notifications = {WarrantyDocumentField.notification, WarrantyDocumentField.re_notification}
        if existing_file.category != category or (
            existing_file.related_field != related_field
            and not (
                category == FileCategory.warranty
                and existing_file.related_field in notifications
                and related_field in notifications
            )
        ):
            raise ValueError("Исходный файл не соответствует выбранному полю документа")

        attached = await session.scalar(
            select(CaseFile)
            .where(
                CaseFile.case_id == case_id,
                CaseFile.category == category,
                CaseFile.related_field == related_field,
                CaseFile.file_path == existing_file.file_path,
            )
            .order_by(CaseFile.id)
            .limit(1)
        )
        if attached:
            return attached

        await asyncio.to_thread(FileManagementService._check_stored_file, existing_file)
        await FileManagementService.ensure_case_capacity(session, case_id, existing_file.size_bytes)
        new_file = CaseFile(
            case_id=case_id,
            category=category,
            related_field=related_field,
            original_name=existing_file.original_name,
            stored_name=existing_file.stored_name,
            file_path=existing_file.file_path,
            mime_type=existing_file.mime_type,
            size_bytes=existing_file.size_bytes,
        )

        session.add(new_file)
        await session.flush()
        await notify_case_change(session, target.direction, target.regional_center_id)
        return new_file

    @staticmethod
    async def get_for_download(
        session: AsyncSession, file_id: int
    ) -> tuple[Path, CaseFile]:
        """Получить кортеж из пути к файлу и объекта БД для скачивания"""
        case_file = await FileManagementService.get_file_by_id(session, file_id)

        if not case_file:
            raise FileNotFoundError(f"Файл с ID {file_id} не найден в базе данных")

        full_path = StorageService.get_full_path(case_file)

        StorageService.check_stored_file(
            full_path, case_file.size_bytes,
            missing_message=f"Файл с ID {file_id} не найден на диске",
        )

        return full_path, case_file

    @staticmethod
    async def get_files_by_case(
        session: AsyncSession,
        case_id: int,
        category: FileCategory | None = None,
    ) -> list[CaseFile]:
        """Получить список файлов случая (для отображения в UI)"""
        condition = [CaseFile.case_id == case_id]

        if category:
            condition.append(CaseFile.category == category)

        stmt = select(CaseFile).where(*condition).order_by(CaseFile.id)
        result = await session.execute(stmt)
        return list(result.scalars().all())

    @staticmethod
    async def get_files_by_case_cached(
        session: AsyncSession,
        case_id: int,
    ) -> dict[str, list]:
        """Получить все файлы случая, сгруппированные по категориям"""
        all_files = await FileManagementService.get_files_by_case(session, case_id)

        all_files_dict = [FileInfo.model_validate(file) for file in all_files]

        grouped_files = {}
        warranty_files = []
        waybill_files = []

        for file in all_files_dict:
            if file.category in ("warranty", "waybill") and file.related_field:
                if file.related_field not in grouped_files:
                    grouped_files[file.related_field] = []
                grouped_files[file.related_field].append(file)

                if file.category == "warranty":
                    warranty_files.append(file)
                elif file.category == "waybill":
                    waybill_files.append(file)

            else:
                if "primary" not in grouped_files:
                    grouped_files["primary"] = []
                grouped_files["primary"].append(file)

        if warranty_files:
            grouped_files["all_warranty"] = warranty_files

        if waybill_files:
            grouped_files["all_waybill"] = waybill_files

        return grouped_files

    @staticmethod
    async def create_archive(
        session: AsyncSession,
        case_id: int,
        category: FileCategory,
    ) -> Path:
        """Создать архив с файлами"""
        files = await FileManagementService.get_files_by_case(
            session, case_id, category
        )

        if not files:
            raise FileNotFoundError(f"Файлов для категории {category.value} не найдено")

        return await StorageService.create_archive(case_id, category, files)
