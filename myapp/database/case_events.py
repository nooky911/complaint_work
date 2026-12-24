import asyncio
import asyncpg
import logging
from collections.abc import Awaitable, Callable
from contextlib import suppress
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from myapp.database.base import engine

CHANNEL = "repair_case_changes"
PASSPORT_CHANNEL = "passport_composition_changes"
logger = logging.getLogger(__name__)
listener_ready = asyncio.Event()


async def publish_case_change(session: AsyncSession, payload: str) -> None:
    """Ставит NOTIFY в текущую транзакцию: PostgreSQL доставит его только при COMMIT"""
    await session.execute(select(func.pg_notify(CHANNEL, payload)))


async def listen_case_changes(
    *,
    on_case: Callable[[str], Awaitable[None]],
    on_passport: Callable[[str], None],
    on_connected: Callable[[], Awaitable[None]],
) -> None:
    """Поддерживает одно подключение LISTEN на процесс и передаёт только данные событий"""

    async def case_changed(_connection, _pid, _channel, payload):
        await on_case(payload)

    def passport_changed(_connection, _pid, _channel, payload):
        on_passport(payload)

    settings = engine.url
    while True:
        connection = None
        try:
            connection = await asyncpg.connect(
                host=settings.host,
                port=settings.port,
                user=settings.username,
                password=settings.password,
                database=settings.database,
                timeout=5,
            )
            disconnected = asyncio.Event()
            connection.add_termination_listener(lambda _, event=disconnected: event.set())
            await connection.add_listener(CHANNEL, case_changed)
            await connection.add_listener(PASSPORT_CHANNEL, passport_changed)
            await on_connected()
            listener_ready.set()
            while not disconnected.is_set():
                try:
                    await asyncio.wait_for(disconnected.wait(), timeout=15)
                except TimeoutError:
                    await asyncio.wait_for(connection.execute("SELECT 1"), timeout=5)
        except (OSError, asyncpg.PostgresError, TimeoutError):
            logger.warning("Соединение с потоком обновлений случаев прервано", exc_info=True)
        finally:
            listener_ready.clear()
            if connection is not None:
                with suppress(OSError, asyncpg.PostgresError, TimeoutError):
                    await connection.close(timeout=3)
        await asyncio.sleep(2)
