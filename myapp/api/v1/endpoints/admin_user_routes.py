from typing import Annotated
from fastapi import APIRouter, Depends, Header, HTTPException, Path
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from myapp.auth.dependencies import require_superadmin
from myapp.database.base import get_db
from myapp.models.user import User
from myapp.schemas.users import (
    AdminDepartmentStructure,
    AdminOrganizationMove,
    AdminOrganizationRename,
    AdminUserCreateData,
    AdminUserData,
    UserProfileResponse,
)
from myapp.services.admin_user_service import AdminUserService
from .user_routes import profile_thumbnail_response


router = APIRouter(prefix="/users", tags=["Пользователь"])


@router.get(
    "/admin",
    response_model=list[UserProfileResponse],
    summary="Все пользователи для админ-панели",
)
async def admin_users(
    session: Annotated[AsyncSession, Depends(get_db)],
    _admin: Annotated[User, Depends(require_superadmin)],
):
    """Возвращает пользователей для админ-панели"""
    return await AdminUserService.list_users(session)


@router.get("/admin/{person_id}/photo")
async def admin_user_photo(
    person_id: Annotated[int, Path(ge=1)],
    _admin: Annotated[User, Depends(require_superadmin)],
    accept: Annotated[str | None, Header()] = None,
    if_none_match: Annotated[str | None, Header()] = None,
):
    """Возвращает администратору миниатюру сотрудника"""
    return await profile_thumbnail_response(person_id, None, accept, if_none_match)


@router.get("/admin/departments", response_model=list[AdminDepartmentStructure])
async def admin_departments(
    session: Annotated[AsyncSession, Depends(get_db)],
    _admin: Annotated[User, Depends(require_superadmin)],
):
    """Возвращает справочник подразделений для администратора"""
    return await AdminUserService.list_departments(session)


async def admin_action(action):
    """Преобразует ошибки административного действия в ответ API"""
    try:
        return await action
    except PermissionError as e:
        raise HTTPException(403, str(e))
    except LookupError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))
    except IntegrityError:
        raise HTTPException(
            409,
            "Данные пользователя конфликтуют с существующей записью. Обновите список и повторите действие.",
        )


@router.put("/admin/departments", response_model=AdminDepartmentStructure)
async def admin_update_department_structure(
    data: AdminDepartmentStructure,
    session: Annotated[AsyncSession, Depends(get_db)],
    admin: Annotated[User, Depends(require_superadmin)],
):
    """Обновляет подчинённость и руководителя подразделения"""
    return await admin_action(AdminUserService.update_department_structure(session, admin.id, data))


@router.patch("/admin/departments/name", response_model=AdminDepartmentStructure)
async def admin_rename_organization_node(
    data: AdminOrganizationRename,
    session: Annotated[AsyncSession, Depends(get_db)],
    admin: Annotated[User, Depends(require_superadmin)],
):
    """Переименовывает подразделение или сектор"""
    return await admin_action(AdminUserService.rename_organization_node(session, admin.id, data))


@router.patch("/admin/{employee_id}/organization")
async def admin_move_organization_employee(
    employee_id: Annotated[int, Path(ge=1)],
    data: AdminOrganizationMove,
    session: Annotated[AsyncSession, Depends(get_db)],
    admin: Annotated[User, Depends(require_superadmin)],
):
    """Перемещает сотрудника в выбранное подразделение или сектор"""
    return await admin_action(AdminUserService.move_organization_employee(session, admin.id, employee_id, data))


@router.post("/admin", status_code=201, summary="Создать пользователя")
async def admin_create_user(
    data: AdminUserCreateData,
    session: Annotated[AsyncSession, Depends(get_db)],
    admin: Annotated[User, Depends(require_superadmin)],
):
    """Создаёт пользователя через админ-панель"""
    return await admin_action(AdminUserService.create_user(session, admin.id, data))


@router.put("/admin/{user_id}", summary="Изменить пользователя и взаимный доступ")
async def admin_update_user(
    user_id: int,
    data: AdminUserData,
    session: Annotated[AsyncSession, Depends(get_db)],
    admin: Annotated[User, Depends(require_superadmin)],
):
    """Обновляет пользователя через админ-панель"""
    return await admin_action(
        AdminUserService.update_user(session, admin.id, user_id, data)
    )


@router.post("/admin/{user_id}/reset-password", summary="Сбросить пароль пользователя")
async def admin_reset_password(
    user_id: int,
    session: Annotated[AsyncSession, Depends(get_db)],
    admin: Annotated[User, Depends(require_superadmin)],
):
    """Сбрасывает пароль через админ-панель"""
    return await admin_action(
        AdminUserService.reset_password(session, admin.id, user_id)
    )
