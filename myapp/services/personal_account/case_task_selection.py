from fastapi import HTTPException
from sqlalchemy import and_, func, or_, select
from sqlalchemy.sql.elements import ColumnElement

from myapp.database.query_builders.case_control_queries import (
    task_access_query,
    task_filter_recipients_query,
    visible_task_case_ids,
)
from myapp.database.query_builders.profile_case_queries import case_stat_condition
from myapp.database.query_builders.query_case_builders import case_display_number
from myapp.database.query_builders.case_selection_queries import case_selection_conditions, case_selection_table
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.user import User, UserEditPartner, team_member_condition
from myapp.services.user_access_service import UserAccessService
from myapp.services.personal_account.case_control import require_visible_notes_case
from myapp.utils.filters_utils import execute_query_and_format_results


TASK_CASE_COLUMNS = (
    "display_number", "locomotive", "equipment", "serial", "supplier", "status", "responsible",
)


def case_editing_group_condition(case_id: int) -> ColumnElement[bool]:
    """Проверяет членство в команде случая или поездной паре ответственного"""
    case_model = RepairCaseEquipment
    owner_id = select(case_model.user_id).where(case_model.id == case_id).correlate(None).scalar_subquery()
    return or_(
        and_(
            case_model.direction == "loco",
            team_member_condition(),
            User.edit_team_id == case_model.edit_team_id,
        ),
        and_(
            case_model.direction == "train",
            or_(User.id == case_model.user_id, User.id.in_(UserAccessService.partner_ids(owner_id))),
        ),
    )


def task_observer_query(author: User, case_id: int, *, exclude_id: int | None = None):
    """Выбирает активных наблюдателей с доступом к направлению и РЦ случая"""
    return task_access_query().where(
        RepairCaseEquipment.id == case_id,
        User.id != (author.id if exclude_id is None else exclude_id),
    )


def task_recipient_query(author: User, case_id: int, *, exclude_id: int | None = None, existing_ids=()):
    """Выбирает ответственного, его группу и руководителей с доступом к случаю"""
    return task_observer_query(author, case_id, exclude_id=exclude_id).where(or_(
        User.id == RepairCaseEquipment.user_id,
        User.id.in_(existing_ids),
        case_editing_group_condition(case_id),
        User.role == "superadmin",
        User.role == "manager",
    ))


def require_task_picker_direction(user: User, direction: str):
    """Проверяет доступ к направлению в форме выбора случаев"""
    if user.restricted_access or not (
        user.role == "superadmin" or user.direction in (direction, "both")
    ):
        raise HTTPException(403, "Направление недоступно для назначения задач")


async def task_picker_owners(session, user: User, direction: str):
    """Возвращает ответственных направления и границы их групп редактирования"""
    require_task_picker_direction(user, direction)
    case_model = RepairCaseEquipment
    visible_owners = select(case_model.user_id).where(
        case_model.direction == direction,
        case_model.id.in_(visible_task_case_ids(user.id)),
    )
    people = (await session.execute(
        select(User.id, User.full_name, team_member_condition().label("loco_team_member"),
               User.edit_team_id, User.direction, User.role, User.is_active)
        .where(or_(
            User.id.in_(visible_owners),
            and_(
                User.is_active,
                ~User.restricted_access,
                or_(User.role == "superadmin", and_(
                    User.role == "editor", User.direction.in_((direction, "both")),
                )),
            ),
        ))
        .order_by(User.full_name, User.id)
    )).all()
    train_partners = {}
    if direction == "train":
        editor_ids = [person.id for person in people if person.is_active and person.role == "editor" and person.direction == "train"]
        pair = UserEditPartner
        for first, second in (await session.execute(select(pair.user_a_id, pair.user_b_id).where(
            pair.user_a_id.in_(editor_ids), pair.user_b_id.in_(editor_ids),
        ))).all():
            train_partners.setdefault(first, set()).add(second)
            train_partners.setdefault(second, set()).add(first)

    train_groups = {}
    for person_id in sorted(train_partners):
        if person_id in train_groups:
            continue
        pending = [person_id]
        while pending:
            member = pending.pop()
            if member in train_groups:
                continue
            train_groups[member] = f"train:{person_id}"
            pending.extend(train_partners[member])

    options = [
        {
            "id": person.id,
            "name": person.full_name,
            "group_key": (
                f"loco:{person.edit_team_id}" if direction == "loco" and person.loco_team_member
                else train_groups.get(person.id)
            ),
            "partner_ids": sorted(train_partners.get(person.id, ())),
        }
        for person in people
    ]
    return sorted(options, key=lambda person: (person["group_key"] is None, person["group_key"] or ""))


def validate_task_picker_owners(options: list[dict], owner_ids: set[int], direction: str):
    """Разрешает одного ответственного или сотрудников с взаимным доступом"""
    selected = [option for option in options if option["id"] in owner_ids]
    if len(selected) != len(owner_ids):
        raise HTTPException(422, "Ответственный недоступен в этом направлении")
    if len(selected) <= 1:
        return
    group = selected[0]["group_key"]
    if not group or any(option["group_key"] != group for option in selected) or (
        direction == "train" and any(
            owner_ids - {option["id"]} - set(option["partner_ids"]) for option in selected
        )
    ):
        raise HTTPException(422, "Вместе можно выбрать только участников одной группы редактирования")


async def search_task_cases(
    session, user: User, direction, filters, offset=0, limit=25, column=None, *,
    search=None, overdue=False, ids_only=False, owner_ids=(),
):
    """Ищет случаи выбранных ответственных в доступном автору направлении"""
    require_task_picker_direction(user, direction)
    selected_owners = set(owner_ids)
    if not selected_owners:
        if ids_only:
            return {"ids": []}
        if column is not None:
            return []
        return {"items": [], "total": 0}
    validate_task_picker_owners(await task_picker_owners(session, user, direction), selected_owners, direction)
    if column is not None and column not in TASK_CASE_COLUMNS:
        raise HTTPException(422, "Неизвестная колонка")
    table = case_selection_table(
        direction,
        lambda: and_(
            RepairCaseEquipment.id.in_(visible_task_case_ids(user.id)),
            RepairCaseEquipment.user_id.in_(selected_owners),
        ),
        task_selection=True,
    )
    try:
        conditions = case_selection_conditions(table, filters, column, allowed_columns=TASK_CASE_COLUMNS)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    for key, value in (search or {}).items():
        term = value.strip()
        if key == "display_number":
            term = term.lstrip("#№").strip()
        if term:
            conditions.append(table.c[key].icontains(term, autoescape=True))
    if overdue:
        conditions.append(case_stat_condition(table.c.id, "overdue"))
    if ids_only:
        return {"ids": list((await session.scalars(select(table.c.id).where(*conditions))).all())}
    if column is not None:
        field = table.c[column]
        return list((await session.scalars(
            select(field).distinct().where(*conditions).order_by(field)
        )).all())
    total = await session.scalar(select(func.count()).select_from(table).where(*conditions))
    items = (await session.execute(
        select(
            table.c.id,
            table.c.responsible_id,
            case_stat_condition(table.c.id, "overdue").label("is_overdue"),
            *(table.c[key] for key in TASK_CASE_COLUMNS),
        )
        .where(*conditions).order_by(table.c.id.desc()).offset(offset).limit(limit)
    )).mappings()
    return {"items": [dict(row) for row in items], "total": total}


async def list_case_editing_group(session, case_id: int) -> list[dict]:
    """Возвращает действующих участников совместного редактирования случая"""
    members = task_access_query().where(
        RepairCaseEquipment.id == case_id,
        case_editing_group_condition(case_id),
    )
    return await execute_query_and_format_results(session, members.order_by(User.full_name, User.id))


async def list_task_recipients(session, user: User, case_id: int, *, include_editing_group=False):
    """Возвращает доступных получателей и при запросе группу случая"""
    await require_visible_notes_case(session, user, case_id)
    stmt = task_recipient_query(user, case_id).order_by(User.full_name, User.id)
    recipients = await execute_query_and_format_results(session, stmt)
    if not include_editing_group:
        return recipients
    observers = task_observer_query(user, case_id).order_by(User.full_name, User.id)
    return {
        "recipients": recipients,
        "observers": await execute_query_and_format_results(session, observers),
        "editing_group": await list_case_editing_group(session, case_id),
    }


async def list_task_filter_recipients(session, user: User, direction: str) -> list[dict]:
    """Возвращает только фактических получателей поручений текущего пользователя"""
    return await execute_query_and_format_results(
        session, task_filter_recipients_query(user.id, direction)
    )


async def require_task_recipients(
    session, author: User, case_id: int, recipients: set[int], *, exclude_id: int | None = None, existing_ids=()
):
    """Проверяет доступность сотрудников для назначения задачи"""
    if not recipients:
        return
    stmt = task_recipient_query(author, case_id, exclude_id=exclude_id, existing_ids=existing_ids)
    allowed = set((await session.scalars(stmt.where(User.id.in_(recipients)))).all())
    if recipients != allowed:
        raise HTTPException(403, "Один или несколько сотрудников недоступны для назначения")


async def selected_task_cases(session, user, selection, *, lock=False):
    """Проверяет доступ к выбранным случаям и при сохранении блокирует их по порядку"""
    require_task_picker_direction(user, selection.direction)
    model = RepairCaseEquipment
    stmt = select(model.id, model.regional_center_id).where(
        model.id.in_(selection.case_ids),
        model.direction == selection.direction,
        model.id.in_(visible_task_case_ids(user.id)),
    ).order_by(model.id)
    if lock:
        stmt = stmt.with_for_update(of=model)
    cases = (await session.execute(stmt)).all()
    if len(cases) != len(selection.case_ids):
        raise HTTPException(403, "Один или несколько выбранных случаев недоступны")
    return cases


async def multi_case_task_options(session, user, selection):
    """Возвращает только сотрудников, доступных для всех выбранных случаев"""
    cases = await selected_task_cases(session, user, selection)
    common = {}
    for case_id, _ in cases:
        options = await list_task_recipients(session, user, case_id, include_editing_group=True)
        for key, people in options.items():
            current = {person["id"]: person for person in people}
            common[key] = current if key not in common else {
                user_id: person for user_id, person in common[key].items() if user_id in current
            }
    result = {key: list(people.values()) for key, people in common.items()}
    if len(cases) == 1:
        result["case_number"] = await session.scalar(
            select(case_display_number()).select_from(RepairCaseEquipment)
            .where(RepairCaseEquipment.id == cases[0].id)
        )
    return result
