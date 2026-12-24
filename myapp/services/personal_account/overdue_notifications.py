import asyncio
import logging
from datetime import timedelta
from sqlalchemy import Date, Integer, Text, column, delete, func, literal, select, table, text
from sqlalchemy.dialects.postgresql import insert

from myapp.database.base import async_session_maker
from myapp.database.query_builders.profile_case_queries import (
    BASELINE_ROWS, BUSINESS_DATE, CAPTURE_DAILY_BASELINE, CASE_COUNTER_ROWS,
    DAILY_BASELINES, case_responsibility_condition, case_overdue,
)
from myapp.models.repair_case_equipment import RepairCaseEquipment as Case
from myapp.models.user import User
from myapp.models.user_notification import UserCaseNotification as Notice

logger = logging.getLogger(__name__)
STATE = table("case_overdue_notice_state", column("case_id", Integer),
              column("user_id", Integer), column("status", Text), column("last_sent_on", Date),
              schema="public")


async def collect_overdue_notices(session):
    """Отправляет уведомления при календарной просрочке и затем раз в неделю"""
    if not await session.scalar(text("SELECT pg_try_advisory_xact_lock(191526, 1)")):
        return
    today = await session.scalar(BUSINESS_DATE)
    yesterday = today - timedelta(days=1)
    await session.execute(CAPTURE_DAILY_BASELINE)
    counter = CASE_COUNTER_ROWS.c
    active = (await session.execute(
        select(
            counter.id, counter.user_id, counter.status, Case.edit_team_id,
            func.public.profile_case_deadline(counter.status).label("duration"),
            func.array_agg(User.id).filter(User.id.is_not(None)).label("recipient_ids"),
        )
        .select_from(
            CASE_COUNTER_ROWS.join(Case, Case.id == counter.id)
            .outerjoin(User, case_responsibility_condition())
        )
        .where(case_overdue(CASE_COUNTER_ROWS, literal(today, Date)))
        .group_by(counter.id, counter.user_id, counter.status, Case.edit_team_id)
    )).mappings().all()
    active_by_id = {row["id"]: row for row in active}
    snapshot = BASELINE_ROWS.c
    baseline = (await session.execute(
        select(snapshot.id, snapshot.status)
        .select_from(DAILY_BASELINES.join(BASELINE_ROWS, literal(True)).join(Case, Case.id == snapshot.id))
        .where(
            DAILY_BASELINES.c.business_day == today,
            Case.date_recorded < text(
                "date_trunc('day', statement_timestamp() AT TIME ZONE 'Asia/Yekaterinburg') "
                "AT TIME ZONE 'Asia/Yekaterinburg'"
            ),
            case_overdue(BASELINE_ROWS, literal(today, Date)),
            case_overdue(BASELINE_ROWS, literal(yesterday, Date)).is_not(True),
        )
    )).all()
    crossed = {row.id: row.status for row in baseline}
    previous = {row.case_id: row for row in (await session.execute(select(STATE))).all()}
    stale = [
        case_id for case_id, row in previous.items()
        if case_id not in active_by_id or active_by_id[case_id]["status"] != row.status
    ]
    if stale:
        await session.execute(delete(STATE).where(STATE.c.case_id.in_(stale)))
        for case_id in stale:
            previous.pop(case_id)
    notices = []
    states = []
    for row in active:
        case_id, owner, status = row["id"], row["user_id"], row["status"]
        last = previous.get(case_id)
        if last is None and crossed.get(case_id) != status:
            continue
        if last is not None and (today - last.last_sent_on).days < 7:
            continue
        recipients = set(row["recipient_ids"] or ())
        if not recipients and row["edit_team_id"] is None:
            continue
        duration = row["duration"]
        for recipient_id in sorted(recipients):
            notices.append(dict(
                user_id=recipient_id, case_id=case_id, kind="overdue_case", detail="", case_status=status,
                overdue_days=duration, event_key=f"overdue-case:{case_id}:{status}:{today}",
            ))
        # Старое обязательное поле user_id хранит ответственного, но не определяет ритм.
        states.append(dict(case_id=case_id, user_id=owner, status=status, last_sent_on=today))
    if notices:
        await session.execute(insert(Notice).values(notices).on_conflict_do_nothing(
            index_elements=[Notice.user_id, Notice.event_key]
        ))
    if states:
        stmt = insert(STATE).values(states)
        await session.execute(stmt.on_conflict_do_update(
            index_elements=[STATE.c.case_id],
            set_={field: stmt.excluded[field] for field in ("user_id", "status", "last_sent_on")},
        ))


async def run_overdue_notices():
    """Проверяет просрочки при запуске и затем каждые пять минут"""
    while True:
        try:
            async with async_session_maker.begin() as session:
                await collect_overdue_notices(session)
        except Exception:
            logger.exception("Не удалось собрать уведомления о просроченных случаях")
        await asyncio.sleep(300)
