from functools import wraps
from typing import Annotated, Literal
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from myapp.auth.dependencies import get_current_user
from myapp.database.base import get_db
from myapp.models.user import User
from myapp.schemas.catalogs import (
    AttachMalfunctionsData,
    CatalogItemData,
    CatalogNameData,
    CopyMalfunctionsData,
)
from myapp.services.catalog_management_service import (
    authorize_catalog,
    save_catalog_reference,
    set_catalog_malfunction_link,
    catalog_data,
    save_catalog_item,
    delete_catalog_reference,
    copy_equipment_malfunctions,
    attach_catalog_malfunctions,
)

router = APIRouter(prefix="/catalog", tags=["Редактор оборудования"])
Session = Annotated[AsyncSession, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]
Direction = Literal["loco", "train"]


def catalog_errors(func):
    """Преобразует ошибки справочника и конкурентных изменений в ответ API"""

    @wraps(func)
    async def wrapped(*args, **kwargs):
        """Сохраняет понятную причину отказа при конфликте справочных данных"""
        try:
            return await func(*args, **kwargs)
        except IntegrityError as error:
            raise HTTPException(
                409, "Запись уже существует или используется; обновите справочник"
            ) from error
        except ValueError as error:
            raise HTTPException(422, str(error)) from error

    return wrapped


@router.get("/{direction}")
async def get_catalog(direction: Direction, session: Session, user: CurrentUser):
    """Возвращает данные доступного редактору направления"""
    authorize_catalog(user, direction)
    return await catalog_data(session, direction)


@router.post("/{direction}/equipment")
@router.put("/{direction}/equipment/{equipment_id}")
async def save_equipment(
    direction: Direction,
    data: CatalogItemData,
    session: Session,
    user: CurrentUser,
    equipment_id: int = 0,
):
    """Сохраняет позицию без возможности удаления оборудования"""
    authorize_catalog(user, direction)
    try:
        return await save_catalog_item(session, direction, equipment_id, data)
    except IntegrityError:
        raise HTTPException(409, "Запись уже существует или используется")


@router.post("/{direction}/{kind}")
@router.put("/{direction}/{kind}/{reference_id}")
@catalog_errors
async def save_reference(
    direction: Direction,
    kind: Literal["suppliers", "malfunctions"],
    data: CatalogNameData,
    session: Session,
    user: CurrentUser,
    reference_id: int = 0,
):
    """Создаёт или переименовывает общий справочник независимо от выбора оборудования"""
    authorize_catalog(user, direction)
    return await save_catalog_reference(session, kind, reference_id, data.name)


@router.put("/{direction}/equipment/{equipment_id}/malfunctions/{malfunction_id}")
@router.delete("/{direction}/equipment/{equipment_id}/malfunctions/{malfunction_id}")
@catalog_errors
async def link_malfunction(
    direction: Direction,
    equipment_id: int,
    malfunction_id: int,
    session: Session,
    user: CurrentUser,
    request: Request,
):
    """Добавляет или удаляет только связь неисправности с выбранной позицией"""
    authorize_catalog(user, direction)
    return await set_catalog_malfunction_link(
        session, direction, equipment_id, malfunction_id, linked=request.method == "PUT"
    )


@router.delete("/{direction}/{kind}/{reference_id}")
async def delete_reference(
    direction: Direction,
    kind: Literal["suppliers", "malfunctions"],
    reference_id: int,
    session: Session,
    user: CurrentUser,
):
    """Удаляет неиспользуемый справочник исключительно по правам администратора"""
    authorize_catalog(user, direction)
    if user.role != "superadmin":
        raise HTTPException(403, "Удаление доступно только администратору")
    try:
        return await delete_catalog_reference(session, kind, reference_id)
    except IntegrityError:
        raise HTTPException(409, "Запись используется, удаление отменено")


@router.post("/{direction}/equipment/{equipment_id}/copy-malfunctions")
@catalog_errors
async def copy_malfunctions(
    direction: Direction,
    equipment_id: int,
    data: CopyMalfunctionsData,
    session: Session,
    user: CurrentUser,
):
    """Привязывает неисправности другого оборудования своего направления одним действием"""
    authorize_catalog(user, direction)
    return await copy_equipment_malfunctions(
        session, direction, equipment_id, data.source_equipment_id
    )


@router.post("/{direction}/equipment/{equipment_id}/malfunctions")
@catalog_errors
async def attach_malfunctions(
    direction: Direction,
    equipment_id: int,
    data: AttachMalfunctionsData,
    session: Session,
    user: CurrentUser,
):
    """Привязывает несколько выбранных неисправностей одной транзакцией"""
    authorize_catalog(user, direction)
    return await attach_catalog_malfunctions(
        session, direction, equipment_id, data.malfunction_ids
    )
