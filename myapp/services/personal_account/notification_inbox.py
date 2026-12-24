from sqlalchemy import DateTime, and_, case, cast, func, literal, or_, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import aliased

from myapp.database.transactional import transactional
from myapp.database.query_builders.case_control_queries import task_status_expression, visible_task_case_ids
from myapp.database.query_builders.profile_case_queries import BUSINESS_DATE
from myapp.database.query_builders.query_case_builders import numbered_cases
from myapp.models.case_task import CaseTask
from myapp.models.repair_case_equipment import RepairCaseEquipment as Case
from myapp.models.user import User
from myapp.models.user_notification import UserCaseNotification as Notice


def task_notice_key(revision, action, request_id):
    """Формирует стабильный ключ события по версии задачи"""
    return f"task:{request_id}:{revision}:{action}"


async def record_task_assignments(
    session, case_id, author_id, request_id, task_number, message, recipients, observers=(),
    *, revision=None,
):
    """Фиксирует новые назначения, не повторяя уведомление в той же ревизии"""
    event_suffix = f"{request_id}:{revision}" if revision is not None else str(request_id)
    notices = [
        dict(user_id=user_id, case_id=case_id, request_id=request_id, actor_id=author_id,
             kind=kind, detail=message, task_number=task_number,
             event_key=f"{kind}:{event_suffix}")
        for kind, people in (("assigned", recipients), ("assigned_copy", observers))
        for user_id in people if user_id != author_id
    ]
    if notices:
        await session.execute(insert(Notice).values(notices).on_conflict_do_nothing(
            index_elements=[Notice.user_id, Notice.event_key]
        ))


async def record_task_notice(session, task, actor_id, action, message):
    """Рассылает событие участникам задачи в транзакции изменения статуса"""
    users = set(task.observer_ids)
    if action == "submit":
        users.add(task.author_id)
    else:
        users.update(await session.scalars(select(CaseTask.recipient_id).where(
            CaseTask.case_id == task.case_id,
            CaseTask.author_id == task.author_id,
            CaseTask.request_id == task.request_id,
        )))
    users.discard(actor_id)
    if users:
        await session.execute(insert(Notice).values([
            dict(user_id=user_id, case_id=task.case_id, request_id=task.request_id,
                 actor_id=actor_id, kind=action, detail=message, task_number=task.task_number,
                 event_key=task_notice_key(task.revision + 1, action, task.request_id))
            for user_id in sorted(users)
        ]).on_conflict_do_nothing(index_elements=[Notice.user_id, Notice.event_key]))


async def sync_personal_notices(session, user_id):
    """Подхватывает напоминания, просрочки и текущие события задач"""
    visible = CaseTask.case_id.in_(visible_task_case_ids(user_id))
    reminders = select(
        literal(user_id), CaseTask.case_id, CaseTask.request_id, literal("reminder"),
        CaseTask.message, func.concat("reminder:", CaseTask.request_id, ":", CaseTask.reminder_date),
        func.coalesce(CaseTask.reminder_delivered_at, func.statement_timestamp()),
    ).where(
        visible, CaseTask.kind == "reminder", CaseTask.author_id == user_id,
        CaseTask.recipient_id == user_id, CaseTask.reminder_read_at.is_(None),
        CaseTask.reminder_date <= BUSINESS_DATE.scalar_subquery(),
    )
    await session.execute(insert(Notice).from_select(
        ["user_id", "case_id", "request_id", "kind", "detail", "event_key", "created_at"],
        reminders,
    ).on_conflict_do_nothing(index_elements=[Notice.user_id, Notice.event_key]))

    # Подхватываем прежние назначения, для которых ещё не создано ни одного события
    assigned_notice = select(Notice.id).where(
        Notice.user_id == user_id,
        Notice.kind == "assigned",
        or_(
            and_(Notice.case_id == CaseTask.case_id, Notice.request_id == CaseTask.request_id),
            Notice.task_number == CaseTask.task_number,
        ),
        Notice.actor_id == CaseTask.author_id,
    ).correlate(CaseTask).exists()
    assignments = select(
        literal(user_id), CaseTask.case_id, CaseTask.request_id, literal("assigned"),
        CaseTask.message, CaseTask.task_number, CaseTask.author_id,
        func.concat("assigned:", CaseTask.request_id), CaseTask.created_at,
    ).where(
        visible, CaseTask.kind == "task", CaseTask.recipient_id == user_id,
        CaseTask.author_id != user_id, CaseTask.created_at.is_not(None),
        CaseTask.completed_at.is_(None),
        CaseTask.review_state.is_distinct_from("terminated"),
        ~assigned_notice,
    )
    await session.execute(insert(Notice).from_select(
        ["user_id", "case_id", "request_id", "kind", "detail", "task_number", "actor_id", "event_key", "created_at"],
        assignments,
    ).on_conflict_do_nothing(index_elements=[Notice.user_id, Notice.event_key]))

    in_copy = CaseTask.observer_ids.any(user_id)
    overdue_tasks = select(
        literal(user_id), CaseTask.case_id, CaseTask.request_id,
        case((in_copy, "overdue_task_copy"), else_="overdue_task"),
        CaseTask.message, CaseTask.task_number,
        func.concat("overdue-task:", CaseTask.request_id, ":", CaseTask.reminder_date),
    ).where(
        visible, CaseTask.kind == "task",
        or_(CaseTask.recipient_id == user_id, in_copy),
        task_status_expression() == "overdue",
    ).distinct()
    await session.execute(insert(Notice).from_select(
        ["user_id", "case_id", "request_id", "kind", "detail", "task_number", "event_key"],
        overdue_tasks,
    ).on_conflict_do_nothing(index_elements=[Notice.user_id, Notice.event_key]))

    history = CaseTask.workflow_history[-1]
    action = history["action"].astext
    workflow = select(
        literal(user_id), CaseTask.case_id, CaseTask.request_id,
        action, history["message"].astext, CaseTask.task_number,
        func.concat("task:", CaseTask.request_id, ":", CaseTask.revision, ":", action),
        cast(history["at"].astext, DateTime(timezone=True)),
        case((action == "submit", CaseTask.completed_by_id), else_=CaseTask.author_id),
    ).where(
        visible, CaseTask.kind == "task", CaseTask.author_id != CaseTask.recipient_id,
        history["at"].astext.is_not(None), history["message"].astext.is_not(None),
        ( (CaseTask.author_id == user_id) & (CaseTask.review_state == "review") & (action == "submit") )
        | ( (CaseTask.recipient_id == user_id) & (CaseTask.in_progress_by_id == user_id)
            & (CaseTask.review_state == "rework") & (action == "return") ),
    ).distinct()
    await session.execute(insert(Notice).from_select(
        ["user_id", "case_id", "request_id", "kind", "detail", "task_number", "event_key", "created_at", "actor_id"],
        workflow,
    ).on_conflict_do_nothing(index_elements=[Notice.user_id, Notice.event_key]))


def visible_notices(user_id):
    """Ограничивает уведомления пользователем и действующими правами на случаи"""
    return (
        Notice.user_id == user_id,
        Notice.dismissed_at.is_(None),
        Notice.case_id.in_(visible_task_case_ids(user_id)),
    )


def task_notice_group(task):
    """Сопоставляет уведомление с исходной группой назначений"""
    return (
        task.kind == "task",
        task.case_id == Notice.case_id,
        task.request_id == Notice.request_id,
        or_(
            and_(Notice.kind.in_(("assigned", "assigned_copy")), task.author_id == Notice.actor_id),
            and_(Notice.kind == "overdue_task_copy", task.task_number == Notice.task_number),
        ),
    )


@transactional
async def read_inbox(session, user_id, before_created_at=None, before_id=None, *, unread_only=False, after_id=None):
    """Возвращает страницу уведомлений или все непрочитанные события"""
    page_size = 5
    if before_created_at is None and after_id is None:
        await sync_personal_notices(session, user_id)
    numbered = numbered_cases()
    actor = aliased(User)
    copy_notice = Notice.kind.in_(("assigned_copy", "overdue_task_copy"))
    membership = aliased(CaseTask)
    # Старое уведомление можно прочитать, но текущие участники видны только участнику задачи.
    current_member = select(membership.id).where(
        *task_notice_group(membership),
        or_(
            and_(Notice.kind == "assigned", membership.recipient_id == user_id),
            and_(copy_notice, membership.observer_ids.any(user_id)),
        ),
    ).correlate(Notice).exists()
    other_recipients = select(func.count()).where(
        *task_notice_group(CaseTask),
        CaseTask.recipient_id != user_id,
    ).correlate(Notice).scalar_subquery()
    assignee = aliased(User)
    first_assignee = (
        select(func.json_build_object("id", assignee.id, "name", assignee.full_name))
        .select_from(CaseTask)
        .join(assignee, assignee.id == CaseTask.recipient_id)
        .where(*task_notice_group(CaseTask))
        .order_by(
            (CaseTask.recipient_id == CaseTask.in_progress_by_id).desc().nulls_last(),
            CaseTask.id,
        )
        .limit(1)
        .correlate(Notice)
        .scalar_subquery()
    )
    linked_cases_count = select(func.count(CaseTask.case_id.distinct())).where(
        CaseTask.task_number == Notice.task_number,
        CaseTask.author_id == Notice.actor_id,
        CaseTask.case_id.in_(visible_task_case_ids(user_id)),
        or_(CaseTask.recipient_id == user_id, CaseTask.observer_ids.any(user_id)),
    ).correlate(Notice).scalar_subquery()
    stmt = (
        select(
            Notice.id, Notice.case_id, Notice.request_id, Notice.actor_id, Notice.kind,
            Notice.detail, Notice.case_status, Notice.overdue_days, Notice.task_number,
            Notice.created_at, Notice.read_at, Case.direction, numbered.c.display_number.label("number"),
            actor.full_name.label("actor_name"),
            case((Notice.kind.in_(("assigned", "assigned_copy")), linked_cases_count)).label("case_count"),
            case(
                (and_(Notice.kind == "assigned", current_member), other_recipients),
                (and_(Notice.kind == "assigned_copy", current_member), func.greatest(other_recipients - 1, 0)),
                else_=0,
            ).label("other_recipients"),
            case((and_(copy_notice, current_member), first_assignee)).label("assignee"),
        )
        .join(Case, Case.id == Notice.case_id)
        .join(numbered, numbered.c.id == Notice.case_id)
        .outerjoin(actor, actor.id == Notice.actor_id)
        .where(*visible_notices(user_id))
        .order_by(Notice.created_at.desc(), Notice.id.desc())
    )
    if after_id is not None:
        rows = await session.execute(stmt.where(Notice.id > after_id, Notice.read_at.is_(None)))
        return {"items": [dict(row) for row in rows.mappings().all()]}
    if unread_only:
        rows = (await session.execute(stmt.where(Notice.read_at.is_(None)))).mappings().all()
        return {"items": [dict(row) for row in rows], "unread": len(rows), "next_cursor": None}
    stmt = stmt.limit(page_size + 1)
    if before_created_at is not None:
        stmt = stmt.where(
            tuple_(Notice.created_at, Notice.id) < tuple_(before_created_at, before_id)
        )
    unread = await session.scalar(select(func.count()).select_from(Notice).where(
        *visible_notices(user_id), Notice.read_at.is_(None)
    ))
    rows = (await session.execute(stmt)).mappings().all()
    items = [dict(row) for row in rows[:page_size]]
    next_cursor = (
        {"before_created_at": items[-1]["created_at"], "before_id": items[-1]["id"]}
        if len(rows) > page_size else None
    )
    latest_id = None
    if before_created_at is None:
        latest_id = await session.scalar(
            select(func.coalesce(func.max(Notice.id), 0)).where(Notice.user_id == user_id)
        )
    return {"items": items, "unread": unread, "next_cursor": next_cursor, "latest_id": latest_id}


@transactional
async def mark_notices_read(session, user_id, notice_ids):
    """Отмечает прочитанными только события, показанные пользователю"""
    await session.execute(update(Notice).where(
        *visible_notices(user_id), Notice.id.in_(notice_ids), Notice.read_at.is_(None)
    ).values(read_at=func.statement_timestamp()))


@transactional
async def dismiss_notice(session, user_id, notice_id):
    """Скрывает выбранное уведомление без изменения связанной записи"""
    await session.execute(update(Notice).where(*visible_notices(user_id), Notice.id == notice_id)
                          .values(dismissed_at=func.statement_timestamp()))
