import json
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from myapp.auth.dependencies import get_current_user
from myapp.database.base import get_db
from myapp.models.user import User
from myapp.services.restricted_view_service import (
    display_numbers,
    filter_options,
    get_case,
    list_cases,
)

router = APIRouter(prefix="/restricted/cases", tags=["Ограниченный просмотр"])


async def restricted_user(user: User = Depends(get_current_user)):
    """Разрешает только профиль ограниченного просмотра"""
    if not user.restricted_access or user.role != "viewer":
        raise HTTPException(403, "Недостаточно прав")
    return user


@router.get("")
async def cases(
    session: AsyncSession = Depends(get_db),
    user: User = Depends(restricted_user),
    sort_order: Literal["asc", "desc"] = "desc",
    page: int = Query(1, ge=1),
    size: int = Query(25, ge=1, le=100),
    filters: str = Query("{}", max_length=20000),
):
    """Возвращает страницу разрешённых случаев"""
    return await list_cases(
        session, user, parse_filters(filters), page, size, sort_order
    )


def parse_filters(filters):
    """Проверяет формат фильтров до построения запроса"""
    try:
        parsed = json.loads(filters)
        if not isinstance(parsed, dict):
            raise ValueError()
        return parsed
    except (ValueError, TypeError):
        raise HTTPException(422, "Некорректные фильтры")


@router.get("/filters")
async def options(
    filters: str = Query("{}", max_length=20000),
    session: AsyncSession = Depends(get_db),
    user: User = Depends(restricted_user),
):
    """Собирает варианты фильтров только из доступных случаев"""
    return await filter_options(session, user, parse_filters(filters))


@router.get("/display-numbers")
async def numbers(
    session: AsyncSession = Depends(get_db),
    user: User = Depends(restricted_user),
    search: str = Query("", pattern=r"^[0-9]*$", max_length=10),
):
    """Ищет номера только среди доступных пользователю случаев"""
    return await display_numbers(session, user, search)


@router.get("/{case_id}")
async def detail(
    case_id: int,
    session: AsyncSession = Depends(get_db),
    user: User = Depends(restricted_user),
):
    """Проверяет РЦ до выдачи карточки с разрешёнными полями"""
    row = await get_case(session, user, case_id)
    if row is None:
        raise HTTPException(404, "Случай не найден")
    return row
