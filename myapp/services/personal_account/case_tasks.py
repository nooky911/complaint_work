from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import uuid5

from fastapi import HTTPException
from sqlalchemy import Sequence, delete, func, null, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.elements import ColumnElement

from myapp.database.query_builders.case_control_queries import task_access_query, task_performer_available
from myapp.database.query_builders.profile_case_queries import BUSINESS_DATE
from myapp.models.case_task import CaseTask
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.user import User
from myapp.schemas.case_tasks import CaseNotesInput, CaseTaskCompletion, CaseTaskInput, CaseTaskRef, CaseTaskUpdate
from myapp.database.transactional import transactional
from myapp.services.case_events import notify_case_change
from myapp.services.personal_account.case_control import (
    require_case_control_scope,
    require_visible_notes_case,
    set_case_control,
)
from myapp.services.personal_account.case_task_selection import (
    require_task_recipients,
    selected_task_cases,
    task_observer_query,
)
from myapp.services.personal_account.reminders import expired_reminder
from myapp.services.personal_account.notification_inbox import record_task_assignments, record_task_notice


CLAIM_TTL = timedelta(minutes=5)


async def lock_case_task_changes(session, case_id: int):
    """Сериализует изменения поручений одного случая"""
    await session.execute(
        select(RepairCaseEquipment.id)
        .where(RepairCaseEquipment.id == case_id)
        .with_for_update()
    )


async def apply_case_notes(session, actor: User, case_id: int, data) -> bool:
    """Сохраняет заметки карточки и сообщает, нужно ли обновить результаты фильтров"""
    changed = await set_case_control(session, actor.id, case_id, data.on_control)
    for task in (*data.new_tasks, data.task, data.reminder):
        changed = await create_case_tasks(session, actor.id, case_id, task) or changed
    await update_case_tasks(
        session, actor, case_id, data.task_updates, data.task_deletions, data.task_completions
    )
    return changed or bool(data.task_updates or data.task_deletions or data.task_completions)


@transactional
async def save_case_notes(session, actor: User, case_id: int, data: CaseNotesInput):
    """Сохраняет заметки отдельно от карточки и обновляет её счётчики"""
    await require_visible_notes_case(session, actor, case_id)
    if data.task_claim:
        await claim_case_task(session, actor, case_id, data.task_claim)
    if await apply_case_notes(session, actor, case_id, data):
        result = await session.execute(
            select(RepairCaseEquipment.direction, RepairCaseEquipment.regional_center_id)
            .where(RepairCaseEquipment.id == case_id)
        )
        direction, center_id = result.one()
        await notify_case_change(session, direction, center_id)


@transactional
async def create_multi_case_task(session, user, selection):
    """Назначает задачу на все выбранные случаи в одной транзакции с общим номером"""
    task = selection.task
    if task.kind == "reminder":
        raise HTTPException(422, "Выберите задачу для выбранных случаев")
    cases = await selected_task_cases(session, user, selection, lock=True)
    requests = {case_id: uuid5(task.request_id, str(case_id)) for case_id, _ in cases}
    existing = (await session.execute(
        select(CaseTask.case_id, CaseTask.task_number)
        .where(CaseTask.author_id == user.id, CaseTask.request_id.in_(requests.values()))
        .distinct()
    )).all()
    if existing:
        if {row.case_id for row in existing} != selection.case_ids:
            raise HTTPException(409, "Состав уже созданной задачи изменился")
        return {"task_number": existing[0].task_number}

    number = await session.scalar(select(Sequence("case_task_number_seq", schema="public").next_value()))
    for index, (case_id, _) in enumerate(cases):
        await create_case_tasks(
            session, user.id, case_id, task.model_copy(update={"request_id": requests[case_id]}),
            task_number=number, notify_assignment=index == 0,
        )
    for center_id in {center_id for _, center_id in cases}:
        await notify_case_change(session, selection.direction, center_id)
    return {"task_number": number}


async def validate_note_date(session, reminder_date, kind):
    """Проверяет допустимую дату напоминания или срок исполнения задачи"""
    today = await session.scalar(BUSINESS_DATE)
    if kind == "reminder" and reminder_date <= today:
        raise HTTPException(422, "Выберите будущую дату напоминания")
    if reminder_date < today:
        raise HTTPException(422, "Срок исполнения не может быть в прошлом")


async def validate_observers(session, author, case_id, kind, recipients, observers):
    """Проверяет доступ наблюдателей к случаю и разделяет роли участников"""
    if observers and (kind != "task" or author.id in observers or recipients & observers):
        raise HTTPException(422, "Выберите наблюдателей отдельно от автора и исполнителей")
    if observers:
        allowed = set((await session.scalars(
            task_observer_query(author, case_id).where(User.id.in_(observers))
        )).all())
        if observers != allowed:
            raise HTTPException(403, "Один или несколько наблюдателей не имеют доступа к случаю")
    return sorted(observers)


async def create_case_tasks(
    session, author_id: int, case_id: int, task: CaseTaskInput | None,
    *, task_number: int | None = None, notify_assignment: bool = True,
) -> bool:
    """Сохраняет новую задачу или напоминание в текущей транзакции"""
    if task is None:
        return False
    await require_case_control_scope(session, author_id, case_id)
    await lock_case_task_changes(session, case_id)
    existing = select(CaseTask.id).where(
        CaseTask.case_id == case_id,
        CaseTask.author_id == author_id,
        CaseTask.request_id == task.request_id,
    )
    if await session.scalar(select(existing.exists())):
        return False
    author = await session.get(User, author_id)
    if author_id in task.recipient_ids:
        raise HTTPException(422, "Для себя выберите «Себе»")
    kind = task.kind or "task"
    recipients = {author_id} if kind == "reminder" else set(task.recipient_ids)
    if kind == "task":
        await require_task_recipients(session, author, case_id, recipients)
    observers = await validate_observers(
        session, author, case_id, kind, recipients, set(task.observer_ids or [])
    )
    await validate_note_date(session, task.reminder_date, kind)
    if kind == "task" and task_number is None:
        task_number = await session.scalar(select(Sequence("case_task_number_seq", schema="public").next_value()))
    stmt = insert(CaseTask).values(
        [
            dict(
                case_id=case_id,
                author_id=author_id,
                recipient_id=recipient_id,
                request_id=task.request_id,
                kind=kind,
                task_number=task_number,
                message=task.message,
                reminder_date=task.reminder_date,
                observer_ids=observers,
            )
            for recipient_id in sorted(recipients)
        ]
    )
    result = await session.execute(
        stmt.on_conflict_do_nothing(constraint="uq_case_task_request")
    )
    created = result.rowcount > 0
    if created and kind == "task" and notify_assignment:
        await record_task_assignments(
            session, case_id, author_id, task.request_id, task_number, task.message, recipients, observers
        )
    return created


async def update_case_tasks(
    session, actor: User, case_id: int,
    updates: list[CaseTaskUpdate], deletions: list[CaseTaskRef],
    completions: list[CaseTaskCompletion] | None = None,
):
    """Сохраняет изменения задач в транзакции карточки"""
    if not updates and not deletions and not completions:
        return
    if actor.role != "superadmin" and any(
        item.author_id != actor.id for item in [*updates, *deletions]
    ):
        raise HTTPException(403, "Изменить или удалить запись может её автор")
    await require_case_control_scope(session, actor.id, case_id)
    await lock_case_task_changes(session, case_id)
    deleted_requests = {(item.author_id, item.request_id) for item in deletions}
    for task in deletions:
        rows = (await session.scalars(select(CaseTask).where(*task_group(case_id, task)))).all()
        if not rows or any(row.revision != task.expected_revision for row in rows):
            raise HTTPException(409, "Запись изменилась. Обновите список перед удалением")
        if actor.id in rows[0].observer_ids:
            raise HTTPException(403, "Наблюдатель может только просматривать задачу")
        if any(active_draft(row) for row in rows):
            raise HTTPException(409, "Задача уже в исполнении")
        await session.execute(delete(CaseTask).where(*task_group(case_id, task)))
    for task in updates:
        if (task.author_id, task.request_id) not in deleted_requests:
            await update_case_task(session, actor, case_id, task)

    for completion in completions or ():
        await complete_case_task(session, actor, case_id, completion)


def task_group(case_id: int, assignment: CaseTask | CaseTaskRef) -> tuple[ColumnElement[bool], ...]:
    """Выбирает все назначения одной задачи"""
    return (
        CaseTask.case_id == case_id,
        CaseTask.author_id == assignment.author_id,
        CaseTask.request_id == assignment.request_id,
    )


def active_draft(task):
    """Учитывает только действующий черновик, не этапы проверки и доработки"""
    return (
        task.review_state is None and task.completed_at is None
        and task.in_progress_by_id is not None and task.claim_token is not None
        and task.claim_until is not None and task.claim_until > datetime.now(timezone.utc)
    )


async def claim_case_task(session, actor, case_id, claim):
    """Закрепляет задачу за первым исполнителем или снимает его черновик"""
    await lock_case_task_changes(session, case_id)
    assignment = await session.scalar(select(CaseTask).where(
        CaseTask.id == claim.task_id, CaseTask.case_id == case_id,
        CaseTask.kind == "task", CaseTask.recipient_id == actor.id, CaseTask.author_id != actor.id,
    ))
    if assignment is None:
        raise HTTPException(403, "Выполнить задачу может её исполнитель")
    owned = assignment.in_progress_by_id == actor.id and assignment.claim_token == claim.claim_token
    if claim.action == "release":
        if not owned or assignment.review_state is not None or assignment.completed_at is not None:
            return
        values = dict(in_progress_by_id=None, claim_token=None, claim_until=None)
    else:
        if assignment.revision != claim.expected_revision or assignment.completed_at or assignment.review_state:
            raise HTTPException(409, "Задача изменилась. Обновите список задач")
        active = active_draft(assignment)
        if active and not owned:
            raise HTTPException(409, "Задачу уже исполняют в другой карточке")
        if claim.action == "renew" and not active:
            raise HTTPException(409, "Срок исполнения черновика истёк. Возьмите задачу повторно")
        values = dict(
            in_progress_by_id=actor.id, claim_token=claim.claim_token,
            claim_until=datetime.now(timezone.utc) + CLAIM_TTL,
        )
    await session.execute(update(CaseTask).where(*task_group(case_id, assignment)).values(**values))


def task_history_entry(actor: User, action: str, message: str):
    """Создаёт запись истории от лица сотрудника, совершившего действие"""
    return {
        "action": action,
        "message": message,
        "name": actor.full_name,
        "at": datetime.now(timezone.utc).isoformat(),
    }


async def complete_case_task(session, actor: User, case_id: int, completion: CaseTaskCompletion):
    """Проверяет участника и сохраняет следующий шаг приёмки задачи"""
    assignment = await session.scalar(select(CaseTask).where(
        CaseTask.id == completion.task_id, CaseTask.case_id == case_id, CaseTask.kind == "task",
    ))
    if assignment is None:
        raise HTTPException(404, "Задача не найдена")
    if assignment.revision != completion.expected_revision:
        raise HTTPException(409, "Задача изменилась. Обновите список задач")
    action = completion.action
    if assignment.review_state == "terminated":
        raise HTTPException(409, "Задача уже прекращена")
    if action == "terminate":
        if assignment.author_id != actor.id:
            raise HTTPException(403, "Прекратить задачу может её автор")
        if assignment.completed_at is not None:
            raise HTTPException(409, "Завершённую задачу нельзя прекратить")
        values = dict(review_state="terminated", in_progress_by_id=None)
    elif action == "submit":
        if assignment.recipient_id != actor.id or assignment.author_id == actor.id:
            raise HTTPException(403, "Выполнить задачу может её исполнитель")
        if assignment.in_progress_by_id != actor.id or assignment.review_state == "review" or assignment.completed_at:
            raise HTTPException(409, "Задача уже отправлена или закреплена за другим исполнителем")
        if assignment.review_state != "rework" and (
            not active_draft(assignment) or assignment.claim_token != completion.claim_token
        ):
            raise HTTPException(409, "Бронь задачи истекла. Возьмите задачу повторно")
        values = dict(review_state="review", completed_by_id=actor.id, completion_message=completion.message)
    else:
        if assignment.author_id != actor.id:
            raise HTTPException(403, "Проверить задачу может её автор")
        if assignment.review_state != "review" or assignment.completed_at:
            raise HTTPException(409, "Задача уже проверена или ещё не отправлена")
        values = dict(review_state="rework" if action == "return" else "accepted")
        if action == "accept":
            values["completed_at"] = func.now()
    await record_task_notice(session, assignment, actor.id, action, completion.message)
    history = [
        *(assignment.workflow_history or []), task_history_entry(actor, action, completion.message),
    ]
    await session.execute(update(CaseTask).where(*task_group(case_id, assignment)).values(
        workflow_history=history, revision=CaseTask.revision + 1,
        claim_token=None, claim_until=None, **values,
    ))


async def update_case_task(session: AsyncSession, actor: User, case_id: int, task: CaseTaskUpdate):
    """Меняет поручение сразу для всех его получателей с сохранением автора"""
    author_id = task.author_id
    rows = (await session.scalars(
        select(CaseTask).where(
            CaseTask.case_id == case_id,
            CaseTask.author_id == author_id,
            CaseTask.request_id == task.request_id,
            expired_reminder().is_not(True),
        ).with_for_update()
    )).all()
    if not rows:
        raise HTTPException(404, "Задача для редактирования не найдена")
    original = rows[0]
    if actor.id in original.observer_ids:
        raise HTTPException(403, "Наблюдатель может только просматривать задачу")
    if any(row.revision != task.expected_revision for row in rows):
        raise HTTPException(409, "Задача изменилась. Обновите список задач")
    reassigning = original.review_state == "rework" and original.completed_at is None
    if reassigning:
        if original.in_progress_by_id is not None and await session.scalar(select(
            task_performer_available(case_id, original.in_progress_by_id),
        )):
            raise HTTPException(409, "Исполнитель ещё имеет доступ к задаче")
        if (task.message, task.reminder_date) != (original.message, original.reminder_date):
            raise HTTPException(422, "При переназначении задачи можно изменить только исполнителей")
    elif original.completed_at is not None or active_draft(original) or original.review_state:
        raise HTTPException(409, "Задача уже в исполнении или проверена")
    is_reminder = original.kind == "reminder"
    if (task.kind and task.kind != original.kind) or (is_reminder and task.recipient_ids) or author_id in task.recipient_ids:
        raise HTTPException(422, "Тип сохранённой записи изменить нельзя")
    if task.reminder_date != original.reminder_date:
        await validate_note_date(session, task.reminder_date, original.kind)

    existing = {row.recipient_id: row for row in rows}
    selected = {author_id} if is_reminder else set(task.recipient_ids)
    if is_reminder:
        await require_case_control_scope(session, author_id, case_id)
        if not await session.scalar(task_access_query().where(
            RepairCaseEquipment.id == case_id, User.id == author_id,
        )):
            raise HTTPException(403, "Автору недоступен этот случай")
    else:
        # Сохранённые назначения остаются действительными после смены ответственного.
        await require_task_recipients(
            session, actor, case_id, selected, exclude_id=author_id, existing_ids=existing.keys()
        )
    author = await session.get(User, author_id)
    if author is None:
        raise HTTPException(404, "Автор задачи не найден")
    observers = await validate_observers(
        session, author, case_id, original.kind, selected,
        set(original.observer_ids if task.observer_ids is None else task.observer_ids),
    )
    next_revision = original.revision + 1
    # В старых назначениях у добавленной строки могла отсутствовать общая история задачи.
    histories: list[list[dict]] = []
    for row in rows:
        row_history = row.workflow_history
        if row_history is not None and row_history:
            histories.append(row_history)
    history = max(histories, key=lambda entries: len(entries), default=None)
    workflow: dict[str, Any] = {"workflow_history": history} if history else {}
    if reassigning:
        workflow.update(
            review_state=None,
            completed_by_id=None,
            completion_message=None,
            workflow_history=[
                *(history or []),
                task_history_entry(actor, "reassign", "Прежний исполнитель больше не имеет доступа к случаю."),
            ],
        )
    previous_observers = set(original.observer_ids)
    for recipient_id, row in existing.items():
        if recipient_id in selected:
            row.message = task.message
            if is_reminder and row.reminder_date != task.reminder_date:
                row.reminder_delivered_at = None
                row.reminder_read_at = None
            row.reminder_date = task.reminder_date
            row.observer_ids = observers
            row.revision = next_revision
            row.in_progress_by_id = row.claim_token = row.claim_until = None
            for field, value in workflow.items():
                setattr(row, field, value)
        else:
            await session.delete(row)
    new_recipients = selected - existing.keys()
    if original.kind == "task":
        await record_task_assignments(
            session, case_id, author_id, task.request_id, original.task_number, task.message,
            new_recipients, set(observers) - previous_observers, revision=next_revision,
        )
    for recipient_id in new_recipients:
        # SQL NULL нужен явно: Python None позволил бы сработать серверным значениям по умолчанию.
        created_fields: dict[str, Any] = {
            "created_on": original.created_on if original.created_on is not None else null(),
            "created_at": original.created_at if original.created_at is not None else null(),
        }
        session.add(CaseTask(
            case_id=case_id,
            author_id=author_id,
            recipient_id=recipient_id,
            request_id=task.request_id,
            kind=original.kind,
            task_number=original.task_number,
            revision=next_revision,
            observer_ids=observers,
            message=task.message,
            reminder_date=task.reminder_date,
            **created_fields,
            **workflow,
        ))
