from collections.abc import Iterator
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Annotated
from fastapi import Depends


def omega_download_path() -> Iterator[Path]:
    """Держит временный файл только до окончания запроса, включая передачу ответа"""
    with TemporaryDirectory(prefix="omega-") as directory:
        yield Path(directory) / "download"


OmegaDownloadPath = Annotated[Path, Depends(omega_download_path, scope="request")]
