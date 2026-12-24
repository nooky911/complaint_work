import asyncio
import json
from collections.abc import AsyncIterator
from typing import Literal
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse

from myapp.auth.dependencies import get_current_user
from myapp.database.base import async_session_maker
from myapp.database.case_events import listener_ready
from myapp.services.case_events import subscribe


router = APIRouter(tags=["Обновления случаев"])


async def case_event_scope(request: Request, direction: str):
    """Проверяет доступ к разделу и возвращает область видимости РЦ"""
    async with async_session_maker() as session:
        user = await get_current_user(request, session)
        if user.restricted_access:
            if direction != "loco":
                raise HTTPException(403, "Недостаточно прав")
            return frozenset(user.allowed_rc_names)
        return None


@router.get("/case-events")
async def case_events(request: Request, direction: Literal["loco", "train"]):
    """Отправляет сигнал обновления списка и фильтров доступного раздела"""
    scope = await case_event_scope(request, direction)
    if not listener_ready.is_set():
        raise HTTPException(503, "Поток обновлений временно недоступен")

    async def stream() -> AsyncIterator[str]:
        loop = asyncio.get_running_loop()
        check_at = loop.time() + 30
        with subscribe(direction, scope) as subscriber:
            yield ": connected\n\n"
            while listener_ready.is_set():
                try:
                    await asyncio.wait_for(subscriber.ready.wait(), timeout=10)
                except TimeoutError:
                    yield ": heartbeat\n\n"
                if loop.time() >= check_at:
                    try:
                        if await case_event_scope(request, direction) != scope:
                            return
                    except HTTPException:
                        return
                    check_at = loop.time() + 30
                cases_changed, passport_ids = subscriber.take_changes()
                if cases_changed:
                    yield "event: cases-changed\ndata: {}\n\n"
                if passport_ids is None or passport_ids:
                    yield f"event: passports-changed\ndata: {json.dumps(passport_ids)}\n\n"

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )
