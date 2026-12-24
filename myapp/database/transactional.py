import asyncio
import logging
from functools import wraps
from typing import Any, Callable
from sqlalchemy.ext.asyncio import AsyncSession


logger = logging.getLogger(__name__)


async def _run_callbacks(callbacks) -> None:
    """Ошибки очистки не меняют результат уже завершённой транзакции"""
    for callback in callbacks:
        try:
            await callback()
        except Exception:
            logger.exception("Не удалось выполнить действие после завершения транзакции")


def transactional(func) -> Callable[..., Any]:
    """Декоратор управления транзакцией"""

    @wraps(func)
    async def wrapper(*args, **kwargs):
        """Сохраняет общую транзакцию после завершения всех вложенных операций"""
        session = kwargs.get("session")
        if not session:
            for arg in args:
                if isinstance(arg, AsyncSession):
                    session = arg
                    break

        if not session or not isinstance(session, AsyncSession):
            raise RuntimeError(f"Неверный аргумент сессии в {func.__name__}")

        depth = session.info.get("transactional_depth", 0)
        session.info["transactional_depth"] = depth + 1
        try:
            result = await func(*args, **kwargs)
            if depth == 0:
                await session.commit()
                session.info.pop("after_rollback", None)
        except (Exception, asyncio.CancelledError):
            if depth == 0:
                session.info.pop("after_commit", None)
                cleanup = session.info.pop("after_rollback", [])
                await session.rollback()
                await _run_callbacks(cleanup)
                logger.exception("Ошибка транзакции в %s", func.__name__)
            raise
        finally:
            session.info["transactional_depth"] = depth

        if depth == 0:
            await _run_callbacks(session.info.pop("after_commit", []))
        return result

    return wrapper
