from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import AwareDatetime
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from myapp.auth.dependencies import get_current_user, require_can_edit_case
from myapp.database.base import get_db
from myapp.database.query_builders.case_control_queries import (
    UNFINISHED_CASE_TASKS_MESSAGE,
    case_has_unfinished_tasks,
)
from myapp.models.repair_case_equipment import RepairCaseEquipment as Case
from myapp.models.user import User
from myapp.schemas.case_tasks import (
    CaseControlInput,
    CaseNotesInput,
    MultiCaseTaskInput,
    TaskCasePickerRequest,
    TaskCaseSelection,
)
from myapp.schemas.references import AuxiliaryItem
from myapp.services.personal_account.case_control import (
    list_controlled_cases,
    require_visible_notes_case,
    set_visible_case_control,
)
from myapp.services.personal_account.case_stats import employee_options, get_case_stats
from myapp.services.personal_account.case_tasks import create_multi_case_task, save_case_notes
from myapp.services.personal_account.case_task_selection import (
    list_task_filter_recipients,
    list_task_recipients,
    multi_case_task_options,
    search_task_cases,
    task_picker_owners,
)
from myapp.services.personal_account.case_task_views import (
    hide_task_center_record,
    list_case_tasks,
    list_task_center,
)
from myapp.services.personal_account.notification_inbox import (
    dismiss_notice,
    mark_notices_read,
    read_inbox,
)
from myapp.services.personal_account.reminders import acknowledge_reminder, next_reminder
from myapp.services.personal_account.task_notifications import case_task_counts, task_count


router = APIRouter(prefix="/users", tags=["Пользователь"])


@router.get("/me/case-stats/employees")
async def get_case_stats_employees(
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
    direction: Literal["loco", "train"],
):
    """Возвращает варианты выбора ответственного для статистики"""
    return await employee_options(session, current_user, direction)


@router.get("/me/case-stats", summary="Счётчики случаев личного кабинета")
async def get_my_case_stats(
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
    direction: Literal["loco", "train"] | None = None,
    owner_id: int | None = None,
):
    """Возвращает счётчики случаев выбранного направления"""
    return await get_case_stats(
        session, current_user, direction or ("train" if current_user.direction == "train" else "loco"), owner_id
    )


@router.get("/me/case-control", response_model=list[int])
async def list_my_controlled_cases(
    response: Response,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
    direction: Literal["loco", "train"] | None = None,
):
    """Возвращает только собственные отметки по доступным случаям"""
    response.headers["Cache-Control"] = "private, no-store"
    return await list_controlled_cases(session, current_user, direction)


@router.put("/me/case-control/{case_id}", status_code=204)
async def update_my_case_control(
    case_id: int,
    data: CaseControlInput,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
):
    """Сохраняет собственную отметку у доступного случая"""
    await set_visible_case_control(session, current_user, case_id, data.enabled)
    return Response(status_code=204)


@router.get("/me/task-case-picker/owners")
async def get_task_case_picker_owners(
    direction: Literal["loco", "train"],
    response: Response,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
):
    """Возвращает ответственных для выбора до загрузки случаев"""
    response.headers["Cache-Control"] = "private, no-store"
    return await task_picker_owners(session, current_user, direction)


@router.post("/me/task-case-picker")
async def get_task_case_picker(
    request: TaskCasePickerRequest,
    response: Response,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    column: str | None = None,
    ids_only: bool = False,
):
    """Возвращает случаи или значения колонки для выбора случая задачи"""
    if ids_only and column is not None:
        raise HTTPException(422, "Выберите список случаев или варианты колонки")
    response.headers["Cache-Control"] = "private, no-store"
    return await search_task_cases(
        session, current_user, request.direction, request.filters, offset, limit, column,
        search=request.search, overdue=request.overdue, ids_only=ids_only, owner_ids=request.owner_ids,
    )


@router.post("/me/multi-case-task/options")
async def get_multi_case_task_options(
    selection: TaskCaseSelection,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
):
    """Возвращает доступных участников для общего назначения"""
    return await multi_case_task_options(session, current_user, selection)


@router.post("/me/multi-case-task", status_code=201)
async def post_multi_case_task(
    selection: MultiCaseTaskInput,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
):
    """Создаёт задачу с общим номером во всех выбранных случаях"""
    return await create_multi_case_task(session, current_user, selection)


@router.get("/me/task-recipients")
async def get_task_recipients(
    case_id: int,
    response: Response,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
    include_editing_group: bool = False,
):
    """Возвращает только коллег, доступных для назначения задачи"""
    response.headers["Cache-Control"] = "private, no-store"
    return await list_task_recipients(
        session, current_user, case_id, include_editing_group=include_editing_group
    )


@router.get("/me/task-filter-recipients", response_model=list[AuxiliaryItem])
async def get_task_filter_recipients(
    direction: Literal["loco", "train"],
    response: Response,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
):
    """Возвращает варианты «Кому?» из собственных поручений по направлению"""
    response.headers["Cache-Control"] = "private, no-store"
    return await list_task_filter_recipients(session, current_user, direction)


@router.get("/me/reminders/next")
async def get_next_reminder(
    response: Response,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
):
    """Возвращает ближайшее непрочитанное напоминание пользователя"""
    response.headers["Cache-Control"] = "private, no-store"
    return await next_reminder(session, current_user.id, restricted=current_user.restricted_access)


@router.post("/me/reminders/acknowledge", status_code=204)
async def acknowledge_my_reminder(
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
    reminder_id: Annotated[int, Query(gt=0)],
    revision: Annotated[int, Query(gt=0)],
    read: bool = True,
):
    """Сохраняет показ или подтверждает прочтение своего напоминания"""
    await acknowledge_reminder(session, current_user.id, reminder_id, revision, read)
    return Response(status_code=204)


@router.get("/me/task-center")
async def get_my_task_center(
    response: Response,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
):
    """Возвращает только личные поручения и напоминания по доступным случаям"""
    response.headers["Cache-Control"] = "private, no-store"
    return {"items": await list_task_center(session, current_user)}


@router.delete("/me/task-center/{task_id}", status_code=204)
async def hide_my_task_center_record(
    task_id: int,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
):
    """Удаляет запись только из личного списка, сохраняя исходную задачу"""
    await hide_task_center_record(session, current_user, task_id)
    return Response(status_code=204)


@router.get("/me/case-notes/{case_id}/deletion-block")
async def get_case_deletion_block(
    response: Response,
    session: Annotated[AsyncSession, Depends(get_db)],
    user_and_case: Annotated[tuple[User, Case | None], Depends(require_can_edit_case)],
):
    """Показывает редактору причину блокировки удаления без раскрытия задач"""
    _, case = user_and_case
    if case is None:
        raise HTTPException(404, "Случай не найден")
    response.headers["Cache-Control"] = "private, no-store"
    blocked = await session.scalar(select(case_has_unfinished_tasks(case.id)))
    return {"reason": UNFINISHED_CASE_TASKS_MESSAGE if blocked else None}


@router.get("/me/case-notes/{case_id}/tasks")
async def get_my_case_tasks(
    case_id: int,
    response: Response,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
):
    """Возвращает доступные пользователю задачи случая"""
    await require_visible_notes_case(session, current_user, case_id)
    response.headers["Cache-Control"] = "private, no-store"
    return await list_case_tasks(session, current_user, case_id)


@router.put("/me/case-notes/{case_id}", status_code=204)
async def save_my_case_notes(
    case_id: int,
    data: CaseNotesInput,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
):
    """Сохраняет заметки отдельно от основных данных случая"""
    await save_case_notes(session, current_user, case_id, data)
    return Response(status_code=204)


@router.get("/me/case-task-counts")
async def get_my_case_task_counts(
    case_ids: Annotated[list[Annotated[int, Query(gt=0)]], Query(min_length=1, max_length=100)],
    response: Response,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
):
    """Возвращает счётчики текущего пользователя для строк списка случаев"""
    response.headers["Cache-Control"] = "private, no-store"
    return await case_task_counts(session, current_user, case_ids)


@router.get("/me/task-count", response_model=int)
async def get_my_task_count(
    response: Response,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
):
    """Возвращает число задач и напоминаний текущего пользователя"""
    response.headers["Cache-Control"] = "private, no-store"
    return await task_count(session, current_user)


@router.get("/me/notifications")
async def get_my_notifications(
    response: Response,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
    before_created_at: Annotated[AwareDatetime | None, Query()] = None,
    before_id: Annotated[int | None, Query(gt=0, le=2**63 - 1)] = None,
    unread_only: bool = False,
    after_id: Annotated[int | None, Query(ge=0, le=2**63 - 1)] = None,
):
    """Возвращает наступившие уведомления текущего пользователя"""
    if (before_created_at is None) != (before_id is None):
        raise HTTPException(422, "Для загрузки старых уведомлений нужны оба поля курсора")
    if unread_only and before_id is not None:
        raise HTTPException(422, "Курсор недоступен при загрузке непрочитанных уведомлений")
    if after_id is not None and (before_id is not None or unread_only):
        raise HTTPException(422, "Для новых уведомлений нужен только начальный ID")
    response.headers["Cache-Control"] = "private, no-store"
    return await read_inbox(
        session, current_user.id, before_created_at=before_created_at, before_id=before_id, unread_only=unread_only, after_id=after_id
    )


@router.post("/me/notifications/read", status_code=204)
async def read_my_notifications(
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
    ids: Annotated[list[int], Query(min_length=1, max_length=5)],
):
    """Отмечает показанные пользователю уведомления прочитанными"""
    await mark_notices_read(session, current_user.id, ids)
    return Response(status_code=204)


@router.delete("/me/notifications/{notice_id}", status_code=204)
async def delete_my_notification(
    notice_id: int,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
):
    """Убирает уведомление из списка текущего пользователя"""
    await dismiss_notice(session, current_user.id, notice_id)
    return Response(status_code=204)
