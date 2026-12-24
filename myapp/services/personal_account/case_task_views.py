from fastapi import HTTPException
from sqlalchemy import and_, case, cast, false, func, or_, select, tuple_
from sqlalchemy.dialects.postgresql import JSONB, JSONPATH, aggregate_order_by, insert
from sqlalchemy.orm import aliased

from myapp.database.transactional import transactional
from myapp.database.query_builders.case_control_queries import (
    current_performer,
    task_for_execution,
    task_performer_available,
    task_status_expression,
    visible_task_case_ids,
)
from myapp.database.query_builders.query_case_builders import case_display_number
from myapp.models.case_task import CaseTask, TaskCenterHidden
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.user import User
from myapp.services.personal_account.reminders import expired_reminder


def visible_case_task_rows(stmt, user: User, case_id: int):
    """Ограничивает выборку поручениями, доступными пользователю"""
    stmt = stmt.where(CaseTask.case_id == case_id, expired_reminder().is_not(True))
    if user.role != "superadmin":
        visible = select(CaseTask.author_id, CaseTask.request_id).where(
            CaseTask.case_id == case_id,
            or_(
                CaseTask.author_id == user.id,
                task_for_execution(user.id),
                CaseTask.observer_ids.any(user.id),
            ),
        )
        stmt = stmt.where(tuple_(CaseTask.author_id, CaseTask.request_id).in_(visible))
    return stmt


async def can_view_task_photo(session, user: User, case_id: int, person_id: int):
    """Разрешает фото только участника видимой задачи"""
    stmt = visible_case_task_rows(select(CaseTask.id), user, case_id).where(
        CaseTask.kind == "task",
        or_(CaseTask.author_id == person_id, CaseTask.recipient_id == person_id, CaseTask.observer_ids.any(person_id)),
    )
    return await session.scalar(select(stmt.exists()))


def task_observers():
    """Возвращает имена наблюдателей той же задачи"""
    observer = aliased(User)
    return (
        select(func.json_agg(aggregate_order_by(
            func.json_build_object("id", observer.id, "name", observer.full_name), observer.id,
        )))
        .where(CaseTask.observer_ids.any(observer.id))
        .correlate(CaseTask)
        .scalar_subquery()
    )


async def list_case_tasks(session, user: User, case_id: int):
    """Возвращает одну запись на поручение со списком его исполнителей"""
    recipient = aliased(User)
    stmt = (
        select(
            CaseTask.id,
            CaseTask.author_id,
            CaseTask.request_id,
            CaseTask.message,
            CaseTask.reminder_date,
            CaseTask.created_on,
            CaseTask.created_at,
            CaseTask.task_number,
            RepairCaseEquipment.direction,
            CaseTask.reminder_delivered_at,
            CaseTask.reminder_read_at,
            CaseTask.completed_at,
            current_performer().label("in_progress_by_id"),
            CaseTask.revision,
            CaseTask.review_state,
            and_(
                CaseTask.review_state == "rework",
                CaseTask.completed_at.is_(None),
                ~task_performer_available(CaseTask.case_id, CaseTask.in_progress_by_id),
            ).label("can_reassign"),
            CaseTask.workflow_history,
            task_observers().label("observers"),
            CaseTask.completion_message,
            CaseTask.completed_by_id,
            CaseTask.kind,
            User.full_name.label("author_name"),
            CaseTask.recipient_id,
            recipient.full_name.label("recipient_name"),
        )
        .join(RepairCaseEquipment, RepairCaseEquipment.id == CaseTask.case_id)
        .join(User, User.id == CaseTask.author_id)
        .join(recipient, recipient.id == CaseTask.recipient_id)
        .order_by(CaseTask.id)
    )
    stmt = visible_case_task_rows(stmt, user, case_id)
    admin = user.role == "superadmin"

    tasks = {}
    for row in (await session.execute(stmt)).mappings():
        key = (row["author_id"], row["request_id"])
        personal = row["kind"] == "reminder"
        observers = row.get("observers") or []
        can_edit = (admin or row["author_id"] == user.id) and not any(
            person["id"] == user.id for person in observers
        )
        if key not in tasks:
            tasks[key] = {
                "id": row["id"],
                "kind": row["kind"],
                "revision": row["revision"],
                "message": row["message"],
                "reminder_date": row["reminder_date"],
                "created_on": row["created_on"],
                "created_at": row.get("created_at"),
                "task_number": row.get("task_number"),
                "direction": row.get("direction"),
                "completed_at": row["completed_at"],
                **({
                    "reminder_delivered_at": row["reminder_delivered_at"],
                    "reminder_read_at": row["reminder_read_at"],
                } if personal else {}),
                "completion_message": row["completion_message"],
                "completion_task_id": None,
                "review_task_id": row["id"] if row["author_id"] == user.id and row["review_state"] == "review" else None,
                "review_state": row["review_state"],
                "workflow_history": row["workflow_history"] or [],
                "claimed": row["in_progress_by_id"] is not None,
                "terminate_task_id": row["id"] if not personal and row["author_id"] == user.id and row["completed_at"] is None and row["review_state"] != "terminated" else None,
                "can_reassign": can_edit and bool(row["can_reassign"]),
                "author_name": None if personal else row["author_name"],
                "author_photo_user_id": None if personal else row["author_id"],
                "edit_author_id": row["author_id"] if can_edit else None,
                "edit_request_id": row["request_id"] if can_edit else None,
                "recipients": [],
                "observers": observers,
            }
        if not personal:
            if (
                row["recipient_id"] == user.id and row["author_id"] != user.id and row["completed_at"] is None
                and row["in_progress_by_id"] in (None, user.id)
                and row["review_state"] not in ("review", "terminated")
            ):
                tasks[key]["completion_task_id"] = row["id"]
            tasks[key]["recipients"].append({
                "id": row["recipient_id"] if can_edit else None,
                "name": row["recipient_name"],
                "photo_user_id": row["recipient_id"],
                "completed": row["recipient_id"] == row["completed_by_id"],
                "performing": row["recipient_id"] == (row["in_progress_by_id"] or row["completed_by_id"]),
            })
    return list(tasks.values())


def task_center_assignment(user_id: int):
    assignment = aliased(CaseTask)
    return select(assignment.id).where(
        assignment.case_id == CaseTask.case_id,
        assignment.author_id == CaseTask.author_id,
        assignment.request_id == CaseTask.request_id,
        assignment.recipient_id == user_id,
    ).correlate(CaseTask)


def task_center_groups(user_id: int):
    """Идентификаторы видимых пользователю групп задач и напоминаний"""
    return (
        select(func.min(CaseTask.id))
        .where(
            CaseTask.case_id.in_(visible_task_case_ids(user_id)),
            expired_reminder().is_not(True),
            or_(
                CaseTask.author_id == user_id,
                and_(
                    CaseTask.kind == "task",
                    or_(task_center_assignment(user_id).exists(), CaseTask.observer_ids.any(user_id)),
                ),
            ),
        )
        .group_by(CaseTask.case_id, CaseTask.author_id, CaseTask.request_id)
        .correlate(None)
    )


async def task_center_hiding_available(session):
    # При поэтапном обновлении список работает и до применения миграции
    return await session.scalar(select(func.to_regclass("task_center_hidden").is_not(None)))


@transactional
async def hide_task_center_record(session, user: User, task_id: int):
    """Скрывает видимую завершённую задачу только у текущего пользователя"""
    task = await session.scalar(select(CaseTask).where(
        CaseTask.id == task_id, CaseTask.id.in_(task_center_groups(user.id)),
    ).with_for_update())
    if task is None or task.kind != "task":
        raise HTTPException(404, "Запись не найдена")
    if task.completed_at is None and task.review_state != "terminated":
        raise HTTPException(409, "Удалить из списка можно только завершённую запись")
    if not await task_center_hiding_available(session):
        raise HTTPException(503, "Скрытие записей пока недоступно")
    await session.execute(insert(TaskCenterHidden).values(
        user_id=user.id, task_id=task.id,
    ).on_conflict_do_nothing())


async def list_task_center(session, user: User):
    """Собирает личные напоминания, поручения и назначенные задачи без дублей"""
    assignment = aliased(CaseTask)
    recipient = aliased(User)
    recipients = (
        select(func.json_agg(aggregate_order_by(
            func.json_build_object("id", recipient.id, "name", recipient.full_name),
            assignment.id,
        )))
        .select_from(assignment)
        .join(recipient, recipient.id == assignment.recipient_id)
        .where(
            assignment.case_id == CaseTask.case_id,
            assignment.author_id == CaseTask.author_id,
            assignment.request_id == CaseTask.request_id,
        )
        .correlate(CaseTask)
        .scalar_subquery()
    )
    viewer_assignment = task_center_assignment(user.id)
    assigned = viewer_assignment.exists()
    can_hide = await task_center_hiding_available(session)
    number = case_display_number()
    latest_action = CaseTask.workflow_history[-1]["action"].astext
    latest_action_at = CaseTask.workflow_history[-1]["at"].astext
    submitted_history = func.jsonb_path_query_array(
        CaseTask.workflow_history,
        cast('$[*] ? (@.action == "submit")', JSONPATH),
        type_=JSONB,
    )
    stmt = (
        select(
            CaseTask.id, CaseTask.case_id, CaseTask.author_id,
            CaseTask.request_id, CaseTask.revision, CaseTask.kind, CaseTask.message, CaseTask.task_number,
            CaseTask.created_on, CaseTask.created_at, CaseTask.reminder_date, CaseTask.completed_at,
            CaseTask.completion_message, CaseTask.completed_by_id,
            submitted_history[-1]["at"].astext.label("completion_reply_at"),
            current_performer().label("in_progress_by_id"),
            case(
                (
                    and_(
                        CaseTask.review_state == "rework",
                        latest_action == "return",
                    ),
                    CaseTask.workflow_history[-1]["message"].astext,
                ),
            ).label("rework_comment"),
            latest_action.label("latest_action"), latest_action_at.label("latest_action_at"),
            CaseTask.review_state, CaseTask.reminder_delivered_at, CaseTask.reminder_read_at,
            User.full_name.label("author_name"), RepairCaseEquipment.direction,
            number.label("display_number"), assigned.label("assigned"),
            recipients.label("recipients"),
            task_observers().label("observers"),
            CaseTask.observer_ids.any(user.id).label("observing"),
            task_status_expression().label("status"),
            (and_(
                CaseTask.kind == "task",
                task_status_expression().in_(("completed", "terminated")),
            ) if can_hide else false()).label("can_hide"),
            case((
                and_(
                    CaseTask.kind == "task", CaseTask.author_id == user.id,
                    CaseTask.completed_at.is_(None), CaseTask.review_state.is_distinct_from("terminated"),
                ),
                CaseTask.id,
            )).label("terminate_task_id"),
            case((
                and_(CaseTask.kind == "task", CaseTask.author_id == user.id, CaseTask.review_state == "review",
                     CaseTask.completed_at.is_(None)),
                CaseTask.id,
            )).label("review_task_id"),
            case((
                and_(
                    CaseTask.kind == "task", CaseTask.author_id != user.id, CaseTask.completed_at.is_(None),
                    CaseTask.review_state.is_distinct_from("review"),
                    CaseTask.review_state.is_distinct_from("terminated"),
                    or_(
                        current_performer() == user.id,
                        and_(CaseTask.review_state.is_distinct_from("rework"), current_performer().is_(None)),
                    ),
                ),
                viewer_assignment.scalar_subquery(),
            )).label("completion_task_id"),
            and_(
                CaseTask.author_id == user.id,
                or_(CaseTask.claim_until.is_(None), CaseTask.claim_until <= func.statement_timestamp()),
            ).label("can_delete"),
        )
        .join(RepairCaseEquipment, RepairCaseEquipment.id == CaseTask.case_id)
        .join(User, User.id == CaseTask.author_id)
        .where(CaseTask.id.in_(task_center_groups(user.id)))
        .order_by(CaseTask.id)
    )
    if can_hide:
        hidden = select(TaskCenterHidden.task_id).where(
            TaskCenterHidden.user_id == user.id, TaskCenterHidden.task_id == CaseTask.id,
        ).exists()
        stmt = stmt.where(~hidden)
    return [dict(row) for row in (await session.execute(stmt)).mappings()]
