import asyncio
import logging
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from myapp.train.services.passport_sync_service import sync_new_train_passports
from myapp.config import settings
from myapp.services.omega_services.product_passport_sync_service import (
    ProductPassportSyncService,
)


logger = logging.getLogger("uvicorn.error")


async def run_product_passport_sync_scheduler() -> None:
    """Повторяет неудачную синхронизацию через час и запускает ежедневную проверку"""
    reason = "старт приложения"
    pending = {"loco", "train"}
    while True:
        logger.info("Запуск синхронизации паспортов: %s", reason)
        if "loco" in pending:
            try:
                result = await ProductPassportSyncService.sync_new_passports(
                    insert_only=True
                )
                logger.info("Результат синхронизации паспортов: %s", result)
                if result and not result.get("failed"):
                    pending.remove("loco")
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Не удалось выполнить синхронизацию паспортов")
        if "train" in pending:
            try:
                result = await sync_new_train_passports()
                logger.info("Результат синхронизации поездных паспортов: %s", result)
                if result and not result.get("errors") and not result.get("busy"):
                    pending.remove("train")
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Не удалось выполнить синхронизацию поездных паспортов")
        daily_delay = _seconds_until_next_run()
        delay = min(3600, daily_delay) if pending else daily_delay
        next_run = datetime.now(ZoneInfo("Asia/Yekaterinburg")) + timedelta(seconds=delay)
        logger.info("Следующая синхронизация паспортов: %s", next_run.isoformat())
        if pending:
            logger.warning("Ожидают повторной попытки направления: %s", ", ".join(sorted(pending)))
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
