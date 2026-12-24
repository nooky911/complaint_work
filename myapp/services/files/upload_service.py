import asyncio
import hashlib
from fastapi import UploadFile
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from myapp.services.case_events import notify_case_change
from myapp.services.case_lock_service import lock_case_for_change
from myapp.database.transactional import transactional
from myapp.validators.file_validator import FileValidator, MAX_FILE_SIZE, HEADER_SIZE
from myapp.services.files.file_management_service import FileManagementService
from myapp.services.storage_service import StorageService
from myapp.models.case_files import (
    CaseFile,
    FileCategory,
    WarrantyDocumentField,
    WaybillDocumentField,
)


class FileUploadService:
    """Сервис для загрузки файлов"""

    @staticmethod
    def _same_content(record: CaseFile, digest: bytes) -> bool:
        """При повторе после потери ответа имя и размер сами по себе недостаточны"""
        path = StorageService.get_full_path(record)
        if not path.is_file() or path.stat().st_size != record.size_bytes:
            return False
        with path.open("rb") as source:
            return hashlib.file_digest(source, "sha256").digest() == digest

    @staticmethod
    async def _process_single_file(
        session: AsyncSession,
        case_id: int,
        category: FileCategory,
        file: UploadFile,
        related_field: WarrantyDocumentField | WaybillDocumentField | None = None,
        *,
        direction: str,
    ) -> CaseFile:
        """Внутренний метод для обработки одного файла: сохранение на диск и запись в БД"""
        # Генерация имен и путей
        stored_name = StorageService.generate_stored_name(file.filename)
        relative_file_path = StorageService.get_relative_path(
            case_id, category, stored_name, related_field, direction=direction
        )

        await FileManagementService.lock_path(session, relative_file_path)
        try:
            # Сохранение файла на сервер
            await StorageService.save_file_to_disk(file, relative_file_path)

            # Создание записи в БД
            case_file = CaseFile(
                case_id=case_id,
                category=category,
                related_field=related_field,
                original_name=file.filename,
                stored_name=stored_name,
                file_path=relative_file_path,
                mime_type=file.content_type,
                size_bytes=file.size,
            )

            session.add(case_file)
            await session.flush()
        except (Exception, asyncio.CancelledError):
            StorageService.get_full_path(relative_file_path).unlink(missing_ok=True)
            raise

        FileManagementService.schedule_cleanup(session, case_file, after_rollback=True)
        return case_file

    @staticmethod
    async def upload_file(
        session: AsyncSession,
        case_id: int,
        category: FileCategory,
        file: UploadFile,
        related_field: WarrantyDocumentField | WaybillDocumentField | None = None,
    ) -> CaseFile:
        """Загрузка одного файла"""
        results = await FileUploadService.upload_files(
            session, case_id, category, [file], related_field
        )
        return results[0]

    @staticmethod
    @transactional
    async def upload_files(
        session: AsyncSession,
        case_id: int,
        category: FileCategory,
        files: list[UploadFile],
        related_field: WarrantyDocumentField | WaybillDocumentField | None = None,
        *,
        skip_existing: bool = False,
        notify: bool = True,
    ) -> list[CaseFile]:
        """Не дублирует сохранённые файлы; при составной записи событие отправляет её сервис"""
        case = await lock_case_for_change(session, case_id)
        FileValidator.validate_attachment(category, related_field)
        existing = []
        if skip_existing:
            existing = (await session.scalars(
                select(CaseFile).where(
                    CaseFile.case_id == case_id,
                    CaseFile.category == category,
                    CaseFile.related_field == related_field,
                )
            )).all()

        reused = []
        pending = []
        total_new_size = 0
        for file in files:
            size = 0
            header = b""
            digest = hashlib.sha256() if existing else None
            while chunk := await file.read(1024 * 1024):
                if not size:
                    header = chunk[:HEADER_SIZE]
                size += len(chunk)
                if size > MAX_FILE_SIZE:
                    raise ValueError("Превышен размер файла")
                if digest is not None:
                    digest.update(chunk)
            await file.seek(0)
            file.size = size
            FileValidator.validate_size(size)
            FileValidator.validate_content(file.filename, file.content_type, header, category)
            for record in existing:
                if (
                    record.original_name == file.filename
                    and record.size_bytes == size
                    and await asyncio.to_thread(
                        FileUploadService._same_content, record, digest.digest()
                    )
                ):
                    reused.append(record)
                    break
            else:
                total_new_size += size
                pending.append(file)

        if not pending:
            return reused
        await FileManagementService.ensure_case_capacity(session, case_id, total_new_size)
        uploaded_files = []
        for file in pending:
            case_file = await FileUploadService._process_single_file(
                session,
                case_id,
                category,
                file,
                related_field,
                direction=case.direction,
            )
            uploaded_files.append(case_file)
        if notify:
            await notify_case_change(session, case.direction, case.regional_center_id)
        return reused + uploaded_files
