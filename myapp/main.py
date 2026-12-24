import asyncio
import logging
from contextlib import asynccontextmanager, suppress

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from myapp.api import api_router
from myapp.config import settings
from myapp.database.case_events import listen_case_changes
from myapp.database.schema_readiness import check_database_schema
from myapp.debug_logger import setup_debug_logging
from myapp.services.case_events import (
    dispatch_case_change,
    dispatch_passport_change,
    resync_subscribers,
)
from myapp.services.passports.product_passport_scheduler import (
    run_product_passport_sync_scheduler,
    stop_manual_passport_sync,
)
from myapp.services.personal_account.overdue_notifications import run_overdue_notices
from myapp.services.personal_account.reminders import run_reminder_cleanup
from scripts.openapi_fix import openapi_encoding_fix

# -*- coding: utf-8 -*-


@asynccontextmanager
async def lifespan(_: FastAPI):
    await check_database_schema()
    print("Схема базы данных проверена. Запуск приложения.")

    passport_sync_task = None
    if settings.OMEGA_SYNC_ENABLED and settings.UL_SYNC_ENABLED:
        passport_sync_task = asyncio.create_task(run_product_passport_sync_scheduler())

    case_events_task = asyncio.create_task(
        listen_case_changes(
            on_case=dispatch_case_change,
            on_passport=dispatch_passport_change,
            on_connected=resync_subscribers,
        )
    )
    reminder_cleanup_task = asyncio.create_task(run_reminder_cleanup())
    overdue_notice_task = asyncio.create_task(run_overdue_notices())
    try:
        yield
    finally:
        reminder_cleanup_task.cancel()
        overdue_notice_task.cancel()
        with suppress(asyncio.CancelledError):
            await overdue_notice_task
        case_events_task.cancel()
        with suppress(asyncio.CancelledError):
            await reminder_cleanup_task
        with suppress(asyncio.CancelledError):
            await case_events_task

    if passport_sync_task:
        passport_sync_task.cancel()
        with suppress(asyncio.CancelledError):
            await passport_sync_task

    await stop_manual_passport_sync()
    print("Приложение завершает работу")


# - ИНИЦИАЛИЗАЦИЯ FASTAPI -
app = FastAPI(
    lifespan=lifespan,
    title="Complaint Management API",
    version="1.0.0",
    description="API для управления случаями неисправностей и рекламационной работой",
    docs_url="/api/docs",
    redoc_url="/api/redoc",
)

# Принудительная установка кодировки
openapi_encoding_fix(app)


logging.basicConfig(level=logging.DEBUG)


# -MIDDLEWARE (CORS) -
# Настройка CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

# Подключаем роуты
app.include_router(api_router)

setup_debug_logging()

if __name__ == "__main__":
    uvicorn.run(
        "myapp.main:app", host="0.0.0.0", port=8000, reload=True, log_level="debug"
    )
