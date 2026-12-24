import logging
import os


def setup_debug_logging() -> None:
    logger = logging.getLogger("fastapi")
    logger.setLevel(logging.DEBUG)

    # Консольный handler
    ch = logging.StreamHandler()
    ch.setLevel(logging.DEBUG)

    formatter = logging.Formatter(
        "%(asctime)s - %(name)s - %(levelname)s - %(message)s"
    )
    ch.setFormatter(formatter)

    logger.addHandler(ch)
    if path := os.getenv("FASTAPI_DEBUG_LOG"):
        try:
            handler = logging.FileHandler(path)
        except OSError:
            logger.warning("Файловый журнал недоступен, используется консоль")
        else:
            handler.setFormatter(formatter)
            logger.addHandler(handler)
