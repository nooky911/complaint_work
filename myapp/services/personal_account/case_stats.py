from collections.abc import Sequence
from typing import Any, TypedDict

from fastapi import HTTPException
from sqlalchemy import Integer, cast, func, select
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from myapp.database.transactional import transactional
from myapp.database.query_builders.profile_case_queries import case_stats_query
from myapp.models.user import User
from myapp.services.user_access_service import UserAccessService


class EmployeeOption(TypedDict):
    id: int
    name: str
    team_id: int | None
    partner_ids: list[int]


def supervises_cases(user: User) -> bool:
    """Проверяет право на статистику сотрудников"""
    return user.role == "superadmin" or (
        user.role == "manager" and not user.restricted_access
    )


async def employee_options(
    session: AsyncSession, user: User, direction: str
) -> list[EmployeeOption]:
    """Возвращает ответственных направления и их действующих напарников"""
    if not supervises_cases(user):
        raise HTTPException(403, "Фильтры доступны руководителю и администратору")
    if user.role != "superadmin" and user.direction not in (direction, "both"):
        raise HTTPException(403, "Направление недоступно")
    stmt = (
        select(User)
        .where(
            User.is_active,
            User.role.in_(("editor", "superadmin")),
            User.direction.in_((direction, "both")),
        )
        .order_by(User.full_name, User.id)
    )
    if user.role != "superadmin":
        if user.department is None:
            return []
        stmt = stmt.where(User.department == user.department)
    employees: Sequence[User] = (await session.scalars(stmt)).all()
    options: list[EmployeeOption] = []
    for employee in employees:
        team_id: int | None = employee.edit_team_id if direction == "loco" else None
        partner_ids: list[int] = []
        if (
            direction == "train"
            and employee.direction == "train"
            or direction == "loco"
            and team_id is not None
        ):
            partner_ids = list(
                (
                    await session.scalars(
                        UserAccessService.partner_ids(employee.id).where(User.is_active)
                    )
                ).all()
            )
        options.append(
            {
                "id": employee.id,
                "name": employee.full_name,
                "team_id": team_id,
                "partner_ids": partner_ids,
            }
        )
    return options


@transactional
async def get_case_stats(
    session: AsyncSession, user: User, direction: str, owner_id: int | None = None
) -> dict[str, Any]:
    """Считает личные или групповые показатели выбранного направления"""
    if user.restricted_access or not (
        user.role == "superadmin" or user.direction in (direction, "both")
    ):
        raise HTTPException(403, "Статистика направления недоступна")
    if not supervises_cases(user):
        if owner_id is not None:
            raise HTTPException(403, "Недоступна статистика другого сотрудника")
        result = await session.scalar(case_stats_query(user.id, direction))
        if not isinstance(result, dict):
            raise HTTPException(500, "Не удалось получить статистику случаев")
        return result

    employees: list[EmployeeOption] = (
        await employee_options(session, user, direction)
        if (owner_id is not None or user.role != "superadmin")
        else []
    )
    if owner_id is not None:
        selected = next(
            (employee for employee in employees if employee["id"] == owner_id), None
        )
        if selected is None:
            raise HTTPException(404, "Ответственный не найден")
        selected_ids = {owner_id, *selected["partner_ids"]}
        employees = [
            employee for employee in employees if employee["id"] in selected_ids
        ]
    owners = [employee["id"] for employee in employees]
    teams: set[int] = set()
    for employee in employees:
        team_id = employee["team_id"]
        if team_id is not None:
            teams.add(team_id)
    team_ids = sorted(teams)
    unrestricted = owner_id is None and user.role == "superadmin"
    result = await session.scalar(
        select(
            func.public.get_scoped_case_stats(
                direction,
                cast(None if unrestricted else owners, ARRAY(Integer)),
                cast(team_ids, ARRAY(Integer)),
                user.id,
                type_=JSONB,
            )
        )
    )
    if not isinstance(result, dict):
        raise HTTPException(500, "Не удалось получить статистику случаев")
    result["scope"] = None if unrestricted else {"owners": owners, "teams": team_ids}
    return result
