from io import BytesIO
from os import fstat
from pathlib import Path
from tempfile import NamedTemporaryFile
from PIL import Image, ImageOps

from myapp.services.storage_service import BASE_STORAGE_PATH

MAX_PHOTO_BYTES = 5 * 1024 * 1024
MAX_PHOTO_PIXELS = 20_000_000


def photo_path(user_id: int) -> Path:
    """Возвращает путь к единственному фото пользователя"""
    return BASE_STORAGE_PATH / "users_media" / str(user_id) / "profile_photo" / "avatar.png"


def save_photo(user_id: int, content: bytes) -> None:
    """Проверяет изображение и атомарно заменяет прежнее фото"""
    try:
        with Image.open(BytesIO(content), formats=["JPEG", "PNG", "WEBP"]) as source:
            if source.width * source.height > MAX_PHOTO_PIXELS:
                raise ValueError("Разрешение фото превышает 20 мегапикселей")
            photo = ImageOps.exif_transpose(source)
            photo.thumbnail((512, 512))
            photo = photo.convert("RGBA")
            photo.info.clear()
    except Image.DecompressionBombError as exc:
        raise ValueError("Разрешение фото превышает 20 мегапикселей") from exc
    except (OSError, SyntaxError) as exc:
        raise ValueError("Выберите корректное фото в формате JPEG, PNG или WebP") from exc

    path = photo_path(user_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as upload:
        temporary_path = Path(upload.name)
        try:
            photo.save(upload, format="PNG")
            upload.close()
            temporary_path.replace(path)
        finally:
            temporary_path.unlink(missing_ok=True)


def read_thumbnail(
    user_id: int,
    version: str | None = None,
    *,
    as_image: bool = False,
    cached_tags: tuple[str, ...] = (),
):
    """Читает версию фото или строит миниатюру именно этой версии"""
    with photo_path(user_id).open("rb") as source:
        stat = fstat(source.fileno())
        current = f"{stat.st_ino}-{stat.st_mtime_ns}-{stat.st_size}"
        if as_image:
            if "*" in cached_tags or f'"{current}"' in cached_tags:
                return current, None
        elif version != current:
            return current, None
        with Image.open(source) as image:
            image.thumbnail((96, 96))
            output = BytesIO()
            image.save(output, format="PNG")
            return current, output.getvalue()
