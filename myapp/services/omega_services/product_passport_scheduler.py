import asyncio
import logging
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from myapp.config import settings
from myapp.services.omega_services.product_passport_sync_service import (
    ProductPassportSyncService,
)
from myapp.train.services.passport_sync_service import sync_new_train_passports

logger = logging.getLogger("uvicorn.error")


_sync_lock = asyncio.Lock()
_manual_task: asyncio.Task[dict[str, dict[str, int] | None]] | None = None


async def sync_passports_once(
    directions: set[str],
    reason: str,
) -> dict[str, dict[str, int] | None]:
    """Выполняет один проход синхронизации по выбранным направлениям"""
    results: dict[str, dict[str, int] | None] = {}
    async with _sync_lock:
        logger.info("Запуск синхронизации паспортов: %s", reason)
        for direction in ("loco", "train"):
            if direction not in directions:
                continue
            try:
                result = (
                    await ProductPassportSyncService.sync_new_passports(
                        insert_only=True
                    )
                    if direction == "loco"
                    else await sync_new_train_passports()
                )
                logger.info(
                    "Результат синхронизации паспортов (%s): %s", direction, result
                )
                results[direction] = result or None
            except Exception:
                results[direction] = None
                logger.exception(
                    "Не удалось выполнить синхронизацию паспортов (%s)", direction
                )
    return results


def start_manual_passport_sync() -> bool:
    """Запускает фоновый проход, если синхронизация свободна"""
    global _manual_task
    if _sync_lock.locked() or (_manual_task is not None and not _manual_task.done()):
        return False
    _manual_task = asyncio.create_task(
        sync_passports_once({"loco", "train"}, "ручной запуск")
    )
    return True


def manual_passport_sync_status() -> dict:
    """Возвращает состояние последнего ручного запуска"""
    if _manual_task is None:
        return {"status": "idle"}
    if not _manual_task.done():
        return {"status": "running"}
    if _manual_task.cancelled():
        return {"status": "idle"}
    return {"status": "finished", "results": _manual_task.result()}


async def stop_manual_passport_sync() -> None:
    """Дожидается отмены ручного запуска при остановке приложения"""
    if _manual_task is not None and not _manual_task.done():
        _manual_task.cancel()
        try:
            await _manual_task
        except asyncio.CancelledError:
            pass


async def run_product_passport_sync_scheduler() -> None:
    """Повторяет неудачную синхронизацию через час и запускает ежедневную проверку"""
    reason = "старт приложения"
    pending = {"loco", "train"}
    while True:
        results = await sync_passports_once(pending, reason)
        pending = {
            direction
            for direction, result in results.items()
            if not result
            or result.get("failed")
            or result.get("errors")
            or result.get("busy")
        }
        daily_delay = _seconds_until_next_run()
        delay = min(3600, daily_delay) if pending else daily_delay
        next_run = datetime.now(ZoneInfo("Asia/Yekaterinburg")) + timedelta(
            seconds=delay
        )
        logger.info("Следующая синхронизация паспортов: %s", next_run.isoformat())
        if pending:
            logger.warning(
                "Ожидают повторной попытки направления: %s", ", ".join(sorted(pending))
            )
        await asyncio.sleep(delay)
        if delay == daily_delay:
            pending = {"loco", "train"}
            reason = "ежедневное расписание"
        else:
            reason = "повтор после ошибки или пустого отчёта UL"


def _seconds_until_next_run() -> float:
    """Считает время до следующего ежедневного запуска"""
    now = datetime.now(ZoneInfo("Asia/Yekaterinburg"))
    next_run = now.replace(
        hour=settings.OMEGA_SYNC_HOUR,
        minute=settings.OMEGA_SYNC_MINUTE,
        second=0,
        microsecond=0,
    )
    if next_run <= now:
        next_run += timedelta(days=1)
    return max((next_run - now).total_seconds(), 1)
