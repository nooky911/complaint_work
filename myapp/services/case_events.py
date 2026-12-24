import asyncio
import json
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from myapp.database.case_events import publish_case_change
from myapp.database.query_builders.expressions import regional_center_access_key
from myapp.models.auxiliaries import RegionalCenter
from myapp.services.cache_service import cache


@dataclass(eq=False)
class CaseEventSubscriber:
    """Хранит сигналы для одного открытого потока"""

    direction: str
    allowed_centers: frozenset[str] | None
    ready: asyncio.Event = field(default_factory=asyncio.Event)
    cases_changed: bool = False
    passport_ids: set[int] = field(default_factory=set)
    passports_resync: bool = False

    def take_changes(self) -> tuple[bool, list[int] | None]:
        """Снимает накопленные сигналы без await; None означает сверку всех паспортов"""
        self.ready.clear()
        cases = self.cases_changed
        passports = None if self.passports_resync else sorted(self.passport_ids)
        self.cases_changed = self.passports_resync = False
        self.passport_ids.clear()
        return cases, passports


_subscribers: set[CaseEventSubscriber] = set()


@contextmanager
def subscribe(
    direction: str, allowed_centers: frozenset[str] | None
) -> Iterator[CaseEventSubscriber]:
    """Регистрирует подписку только на время жизни потока"""
    subscriber = CaseEventSubscriber(direction, allowed_centers)
    _subscribers.add(subscriber)
    try:
        yield subscriber
    finally:
        _subscribers.discard(subscriber)


async def notify_case_change(
    session: AsyncSession, direction: str, *center_ids: int | None
) -> None:
    """Передаёт направление и затронутые РЦ в транзакции изменения случаев"""
    centers = []
    ids = {center for center in center_ids if center is not None}
    if direction == "loco" and ids:
        centers = list(
            await session.scalars(
                select(regional_center_access_key()).where(RegionalCenter.id.in_(ids))
            )
        )
    cache.clear_after_commit(session)
    await publish_case_change(session, json.dumps([direction, centers]))


async def dispatch_case_change(payload: str) -> None:
    """Помечает для обновления подписки подходящего раздела и РЦ"""
    direction, centers = json.loads(payload)
    await cache.clear()
    for subscriber in _subscribers:
        allowed_centers = subscriber.allowed_centers
        if direction == subscriber.direction and (
            allowed_centers is None or not allowed_centers.isdisjoint(centers)
        ):
            subscriber.cases_changed = True
            subscriber.ready.set()


def dispatch_passport_change(payload: str) -> None:
    """Добавляет изменённый паспорт в потоки с доступом к паспортам"""
    passport_id = int(payload)
    for subscriber in _subscribers:
        if subscriber.allowed_centers is None:
            subscriber.passport_ids.add(passport_id)
            subscriber.ready.set()


async def resync_subscribers() -> None:
    """После подключения сверяет данные, которые могли измениться за время разрыва"""
    await cache.clear()
    for subscriber in _subscribers:
        subscriber.cases_changed = True
        subscriber.passports_resync = subscriber.allowed_centers is None
        subscriber.ready.set()
