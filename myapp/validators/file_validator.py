import re
from pathlib import Path
from fastapi import UploadFile

from myapp.models.case_files import FileCategory, WarrantyDocumentField, WaybillDocumentField

MAX_FILE_SIZE = 15 * 1024 * 1024  # 15 МБ
MAX_CASE_SIZE = 100 * 1024 * 1024  # 100 МБ
HEADER_SIZE = 8192

# Расширение, заявленный MIME и заголовок должны указывать на один формат
# Некоторые браузеры отправляют .msg и другие документы как octet-stream
DOCUMENT_TYPES = {
    "pdf": {"application/pdf"},
    "jpg": {"image/jpeg", "image/pjpeg", "image/jfif"},
    "png": {"image/png"},
    "msg": {"application/vnd.ms-outlook", "application/x-ole-storage"},
    "eml": {"message/rfc822", "application/vnd.ms-outlook", "text/plain"},
}
PRIMARY_TYPES = {
    **DOCUMENT_TYPES,
    "webp": {"image/webp"},
    "doc": {"application/msword", "application/x-ole-storage"},
    "docx": {"application/vnd.openxmlformats-officedocument.wordprocessingml.document"},
    "txt": {"text/plain"},
    "csv": {"text/csv", "text/plain", "application/vnd.ms-excel"},
    "rtf": {"application/rtf", "text/rtf"},
    "rpm": {"application/x-rpm"},
    "mp4": {"video/mp4"},
    "mpeg": {"video/mpeg"},
    "avi": {"video/avi", "video/x-msvideo"},
    "mov": {"video/quicktime"},
    "wmv": {"video/x-ms-wmv"},
    "webm": {"video/webm"},
    "3gpp": {"video/3gpp"},
    "zip": {"application/zip", "application/x-zip-compressed", "application/zip-compressed"},
    "rar": {"application/x-rar-compressed", "application/vnd.rar"},
    "7z": {"application/x-7z-compressed"},
}
ALIASES = {"jpeg": "jpg", "jfif": "jpg", "jpe": "jpg", "mpg": "mpeg", "3gp": "3gpp"}
OLE_HEADER = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
SIGNATURES = {
    "pdf": b"%PDF-",
    "jpg": b"\xff\xd8\xff",
    "png": b"\x89PNG\r\n\x1a\n",
    "msg": OLE_HEADER,
    "doc": (OLE_HEADER, b"{\\rtf"),
    "docx": (b"PK\x03\x04", OLE_HEADER),
    "rtf": b"{\\rtf",
    "rpm": b"\xed\xab\xee\xdb",
    "mpeg": (b"\x00\x00\x01\xba", b"\x00\x00\x01\xb3"),
    "wmv": b"\x30\x26\xb2\x75\x8e\x66\xcf\x11",
    "webm": b"\x1a\x45\xdf\xa3",
    "zip": (b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08"),
    "rar": b"Rar!\x1a\x07",
    "7z": b"7z\xbc\xaf\x27\x1c",
}


class FileValidator:
    """Общие проверки загружаемых и повторно используемых документов"""

    @staticmethod
    def validate_attachment(category, related_field) -> None:
        """Поле должно принадлежать выбранному блоку карточки"""
        if category == FileCategory.primary:
            if related_field is not None:
                raise ValueError("Для primary файлов related_field должен быть None")
            return
        expected = {
            FileCategory.warranty: WarrantyDocumentField,
            FileCategory.waybill: WaybillDocumentField,
        }.get(category)
        if expected is None or not isinstance(related_field, expected):
            raise ValueError("Поле документа не соответствует категории файла")

    @staticmethod
    def _format(filename, mime, category) -> str:
        if not filename or len(filename) > 255 or re.search(r"[/\\\x00-\x1f\x7f]", filename):
            raise ValueError("Некорректное имя файла")
        suffix = Path(filename).suffix.lower().lstrip(".")
        ext = ALIASES.get(suffix, suffix)
        types = PRIMARY_TYPES if category == FileCategory.primary else DOCUMENT_TYPES
        if ext not in types or (mime != "application/octet-stream" and mime not in types[ext]):
            raise ValueError(f"Неподдерживаемый формат файла для категории {category.value}")
        return ext

    @staticmethod
    def validate_content(filename, mime, content: bytes, category: FileCategory) -> None:
        """Проверяет сигнатуру без распаковки архива или запуска вложения"""
        ext = FileValidator._format(filename, mime, category)
        header = content[:HEADER_SIZE]
        if ext in ("avi", "webp"):
            marker = b"AVI " if ext == "avi" else b"WEBP"
            valid = header.startswith(b"RIFF") and header[8:12] == marker
        elif ext in ("mp4", "mov", "3gpp"):
            valid = header[4:8] in (b"ftyp", b"moov", b"mdat", b"wide", b"free")
        elif ext in ("csv", "txt"):
            valid = bool(header) and (
                header.startswith((b"\xff\xfe", b"\xfe\xff")) or b"\0" not in header
            )
        elif ext == "eml":
            valid = re.search(
                rb"(?im)^(from|to|date|subject|received|message-id|mime-version|return-path):",
                header,
            )
        else:
            valid = header.startswith(SIGNATURES[ext])
        if not valid:
            raise ValueError("Содержимое файла не соответствует его формату")

    @staticmethod
    def validate_size(size: int) -> None:
        if not size or size < 0:
            raise ValueError("Файл не должен быть пустым")
        if size > MAX_FILE_SIZE:
            raise ValueError(f"Размер файла превышает {MAX_FILE_SIZE // (1024 * 1024)} МБ")

    @staticmethod
    def validate_file(file: UploadFile, category: FileCategory) -> None:
        """Проверяет фактический размер и метаданные файла"""
        FileValidator.validate_size(file.size)
        FileValidator._format(file.filename, file.content_type, category)
