import asyncio
import logging
from collections import defaultdict

from sqlalchemy import select
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from myapp.config import settings
from myapp.database.base import async_session_maker
from myapp.integrations.omega.client import OmegaClient
from myapp.models.auxiliaries import LocomotiveModel
from myapp.models.product_passports import ProductPassport
from myapp.schemas.omega.source import OmegaPassportRootData
from myapp.services.omega_services.product_passport_service import (
    ProductPassportService,
)
from myapp.train.models.train_models import TrainModel
from myapp.services.omega_services.product_passport_sync_service import (
    ProductPassportSyncService,
)
from myapp.train.services.passport_sync_service import (
    add_missing_train_passport,
    parse_train_identity,
    sync_new_train_passports,
)

logger = logging.getLogger("uvicorn.error")


_sync_lock = asyncio.Lock()
_manual_task: asyncio.Task[dict[str, dict[str, int] | None]] | None = None


class PassportSyncBusyError(Exception):
    """Загрузка паспортов уже выполняется"""


async def selective_passport_models(direction: str):
    """Возвращает модели для загрузки, включая модели без сохранённых паспортов"""
    name = (
        TrainModel.train_model_name
        if direction == "train"
        else LocomotiveModel.locomotive_model_name
    )
    model_id = TrainModel.id if direction == "train" else LocomotiveModel.id
    async with async_session_maker() as session:
        rows = (await session.execute(select(model_id, name).order_by(name))).all()
    return [
        {"id": key, "name": label}
        for key, label in rows
        if (
            label in {"ЭС104", "ЭС105"}
            if direction == "train"
            else ProductPassportSyncService._is_eligible(label, "1534")
        )
    ]


async def selective_passport_candidates(
    direction: str,
    model_id: int,
) -> list[tuple[str, OmegaPassportRootData]]:
    """Находит однозначные корни Omega, которых ещё нет в базе"""
    model = next(
        (
            row["name"]
            for row in await selective_passport_models(direction)
            if row["id"] == model_id
        ),
        None,
    )
    if model is None:
        raise ValueError("Модель недоступна для загрузки паспортов")
    client = OmegaClient()
    roots = await asyncio.to_thread(
        client.list_train_passport_roots
        if direction == "train"
        else client.list_passport_roots
    )
    model_column = (
        ProductPassport.train_model_id
        if direction == "train"
        else ProductPassport.locomotive_model_id
    )
    async with async_session_maker() as session:
        rows = (
            await session.execute(
                select(
                    ProductPassport.omega_root_code,
                    model_column,
                    ProductPassport.product_number,
                )
            )
        ).all()
    saved_codes = {code for code, _, _ in rows}
    normalize = ProductPassportService.normalized_number
    saved_numbers = {normalize(number) for _, key, number in rows if key == model_id}
    candidates = defaultdict(list)
    for root in roots:
        try:
            if direction == "train":
                root_model, number = parse_train_identity(root.omega_name)
            else:
                _, root_model, number = ProductPassportSyncService._parse_identity(root)
                if not ProductPassportSyncService._is_eligible(root_model, number):
                    continue
        except ValueError:
            continue
        if root_model.casefold() == model.casefold():
            candidates[normalize(number)].append(root)
    return [
        (model, matches[0])
        for number, matches in sorted(
            candidates.items(), key=lambda item: (len(item[0]), item[0])
        )
        if len(matches) == 1
        and number not in saved_numbers
        and matches[0].omega_root_code not in saved_codes
    ]


async def import_selective_passport(
    direction: str, model_id: int, root_code: int
) -> bool:
    """Повторно проверяет выбранный корень и запускает импорт только на добавление"""
    if _sync_lock.locked() or (_manual_task is not None and not _manual_task.done()):
        raise PassportSyncBusyError("Загрузка паспортов уже выполняется")
    async with _sync_lock:
        candidates = await selective_passport_candidates(direction, model_id)
        for model, root in candidates:
            if root.omega_root_code != root_code:
                continue
            if direction == "loco":
                result = await ProductPassportSyncService.sync_new_passports(
                    selected_root=root
                )
                if result and result["skipped_existing"]:
                    return False
                if not result or not result["imported"]:
                    raise RuntimeError("Импорт локомотивного паспорта не завершился")
                return True
            _, number = parse_train_identity(root.omega_name)
            incoming = await asyncio.to_thread(OmegaClient().get_passport_by_root, root)
            async with async_session_maker() as session:
                async with session.begin():
                    result = await add_missing_train_passport(
                        session, model, number, incoming
                    )
            return bool(result["added"])
    return False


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
