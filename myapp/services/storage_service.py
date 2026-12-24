import uuid
import stat
import tempfile
import zipfile
import asyncio
from pathlib import Path
from datetime import datetime
from fastapi import UploadFile

from myapp.config import settings
from myapp.models.case_files import (
    CaseFile,
    FileCategory,
    WarrantyDocumentField,
    WaybillDocumentField,
)

BASE_STORAGE_PATH: Path = Path(settings.FILE_STORAGE_PATH)

if not BASE_STORAGE_PATH.exists():
    BASE_STORAGE_PATH.mkdir(parents=True, exist_ok=True)


class StoredFileSizeMismatch(ValueError):
    """Размер локального файла не совпадает с сохранённым"""


class StorageService:
    """Сервис для построения путей на диске"""

    @staticmethod
    def check_stored_file(
        path: Path, expected_size: int, *, missing_message: str = "Файл отсутствует в хранилище"
    ) -> None:
        """Проверяет тип и размер файла одним обращением к метаданным диска"""
        try:
            source_stat = path.stat()
        except (FileNotFoundError, NotADirectoryError):
            raise FileNotFoundError(missing_message) from None
        if not stat.S_ISREG(source_stat.st_mode):
            raise FileNotFoundError(missing_message)
        if source_stat.st_size != expected_size:
            raise StoredFileSizeMismatch(
                "Размер файла в хранилище изменился. Обратитесь к администратору"
            )

    @staticmethod
    def _sync_create_archive(
        case_id: int, category: FileCategory, files: list[CaseFile]
    ) -> Path:
        """Создание ZIP-архива"""
        timestamp = (
            datetime.now().strftime("%Y%m%d_%H%M%S") + "_" + uuid.uuid4().hex[:12]
        )

        prefix = {
            FileCategory.primary: "Первичные",
            FileCategory.warranty: "Рекламационные",
            FileCategory.waybill: "ТТН",
        }[category]
        archive_name = f"{prefix}_документы_случая_{case_id}_{timestamp}.zip"

        archive_path = Path(tempfile.gettempdir()) / archive_name

        try:
            with zipfile.ZipFile(archive_path, "w", zipfile.ZIP_DEFLATED) as zipf:
                used_names = set()

                for case_file in files:
                    file_path = StorageService.get_full_path(case_file)

                    original_name = Path(
                        case_file.original_name.replace("\\", "/")
                    ).name
                    arc_name = original_name
                    counter = 1

                    # Решение проблемы одинаковых названий файлов
                    while arc_name in used_names:
                        name_parts = original_name.rsplit(".", 1)
                        name_without_ext = name_parts[0]
                        extension = (
                            "." + name_parts[1] if len(name_parts) == 2 else ""
                        )

                        arc_name = f"{name_without_ext}({counter}){extension}"
                        counter += 1

                    size_error = "Архив не создан: размер одного из файлов изменился"
                    try:
                        StorageService.check_stored_file(file_path, case_file.size_bytes)
                        zipf.write(file_path, arc_name)
                    except StoredFileSizeMismatch:
                        raise ValueError(size_error) from None
                    except (FileNotFoundError, IsADirectoryError):
                        raise FileNotFoundError(
                            "Архив не создан: один из файлов отсутствует в хранилище"
                        ) from None
                    if zipf.getinfo(arc_name).file_size != case_file.size_bytes:
                        raise ValueError(size_error)
                    used_names.add(arc_name)

            return archive_path

        except Exception:
            archive_path.unlink(missing_ok=True)
            raise

    @staticmethod
    def generate_stored_name(original_name: str) -> str:
        """Генерация уникального имени"""
        original_path = Path(original_name)

        file_extension = original_path.suffix.lower()
        unique_id = uuid.uuid4().hex[:16]
        timestamp = int(datetime.now().timestamp())

        if file_extension:
            return f"{unique_id}_{timestamp}{file_extension}"
        else:
            return f"{unique_id}_{timestamp}"

    @staticmethod
    def get_relative_path(
        case_id: int,
        category: FileCategory,
        stored_name: str,
        related_field: WarrantyDocumentField | WaybillDocumentField | None = None,
        *,
        direction: str,
    ) -> str:
        """Относительный путь для хранения файла"""
        if direction not in ("loco", "train") or case_id <= 0:
            raise ValueError("Некорректное направление или ID случая")
        case_id_str = str(case_id)
        relative_path_base = Path("cases") / direction / case_id_str

        if category == FileCategory.primary:
            relative_path = relative_path_base / "primary" / stored_name
        elif category == FileCategory.warranty and related_field:
            field_value = str(related_field.value)
            relative_path = relative_path_base / "warranty" / field_value / stored_name
        elif category == FileCategory.waybill and related_field:
            field_value = str(related_field.value)
            relative_path = relative_path_base / "waybill" / field_value / stored_name
        else:
            raise ValueError(
                f"Некорректные параметры: category={category}, related_field={related_field}"
            )

        if any(part in (".", "..") for part in relative_path.parts):
            raise ValueError("Недопустимый путь")

        return relative_path.as_posix()

    @staticmethod
    def get_full_path(path_or_model: str | CaseFile) -> Path:
        """Получить полный путь к файлу на диске"""
        if isinstance(path_or_model, CaseFile):
            relative_path_str = path_or_model.file_path
        else:
            relative_path_str = path_or_model

        base = BASE_STORAGE_PATH.resolve()
        full_path = (base / relative_path_str).resolve()
        if not full_path.is_relative_to(base) or full_path == base:
            raise ValueError("Путь выходит за пределы хранилища")

        full_path.parent.mkdir(parents=True, exist_ok=True)

        return full_path

    @staticmethod
    async def save_file_to_disk(file: UploadFile, relative_path: str) -> None:
        """Сохранение загруженного файла на диск"""
        try:
            full_path = StorageService.get_full_path(relative_path)
            with full_path.open("wb") as destination:
                while chunk := await file.read(1024 * 1024):
                    await asyncio.to_thread(destination.write, chunk)
        finally:
            await file.close()

    @staticmethod
    async def create_archive(
        case_id: int, category: FileCategory, files: list[CaseFile]
    ) -> Path:
        """Выносим блокирующую операцию в отдельный поток"""
        return await asyncio.to_thread(
            StorageService._sync_create_archive, case_id, category, files
        )
