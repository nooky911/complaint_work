from fastapi import Depends, HTTPException, status, Request
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from typing import Annotated, NoReturn
from sqlalchemy.orm import selectinload

from myapp.auth.tokens import decode_token
from myapp.database.base import get_db
from myapp.models import RepairCaseEquipment
from myapp.models.user import User
from myapp.services.files.file_management_service import FileManagementService
from myapp.services.user_access_service import UserAccessService


def raise_401(detail: str) -> NoReturn:
    """Быстрое создание 401 ошибки с WWW-Authenticate заголовком"""
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


async def get_current_user(
    request: Request,
    session: Annotated[AsyncSession, Depends(get_db)],
) -> User:
    """Получает текущего авторизованного пользователя из cookie или заголовка"""

    # Получаем токен из кук или заголовка
    token = request.cookies.get("access_token")
    if not token:
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ")[1]

    if not token:
        raise_401("Not authenticated")

    # Декод токена
    payload = decode_token(token)
    if payload is None:
        raise_401("Invalid or expired token")

    user_id = payload.get("sub")
    if user_id is None:
        raise_401("Invalid token format")

    # Преобразование user_id в int
    try:
        user_id_int = int(user_id)
    except (ValueError, TypeError):
        raise_401("Invalid user ID format")

    # Получаем пользователя из БД
    user = await session.get(User, user_id_int)
    if user is None:
        raise_401("Пользователь не найден")

    # Проверка на активность
    if not user.is_active:
        raise_401("Аккаунт деактивирован")
    if payload.get("ver", 0) != user.auth_version:
        raise_401("Сессия завершена. Войдите снова")

    if user.restricted_access:
        allowed = {
            ("GET", "/api/v1/users/me"),
            ("GET", "/api/v1/case-events"),
            ("GET", "/api/v1/users/me/case-control"),
            ("GET", "/api/v1/users/me/task-recipients"),
            ("GET", "/api/v1/users/me/notifications"),
            ("POST", "/api/v1/users/me/notifications/read"),
            ("GET", "/api/v1/users/me/reminders/next"),
            ("POST", "/api/v1/users/me/reminders/acknowledge"),
            ("GET", "/api/v1/users/me/task-count"),
            ("GET", "/api/v1/users/me/case-task-counts"),
            ("POST", "/api/v1/users/me/password"),
            ("POST", "/api/v1/auth/logout"),
        }
        path = request.url.path
        notes_prefix = "/api/v1/users/me/case-notes/"
        photo_parts = path.removeprefix(notes_prefix).split("/")
        case_task_photo_path = (
            path.startswith(notes_prefix)
            and len(photo_parts) == 3
            and photo_parts[0].isdigit()
            and photo_parts[1] == "task-photos"
            and photo_parts[2].isdigit()
        )
        if (request.method, path) not in allowed and not (
            (request.method == "GET" and path.startswith("/api/v1/restricted/cases"))
            or (request.method == "DELETE" and path.startswith("/api/v1/users/me/notifications/")
                and path.removeprefix("/api/v1/users/me/notifications/").isdigit())
            or (request.method == "PUT" and path.startswith("/api/v1/users/me/case-control/")
                and path.removeprefix("/api/v1/users/me/case-control/").isdigit())
            or (request.method == "GET" and path.startswith("/api/v1/users/me/case-notes/") and path.endswith("/tasks")
                and path.removeprefix("/api/v1/users/me/case-notes/").removesuffix("/tasks").isdigit())
            or (request.method == "GET" and case_task_photo_path)
            or (request.method == "PUT" and path.startswith("/api/v1/users/me/case-notes/")
                and path.removeprefix("/api/v1/users/me/case-notes/").isdigit())
        ):
            raise HTTPException(403, "Недостаточно прав")
    if request.method not in ("GET", "HEAD", "OPTIONS") and user.role != "superadmin":
        path = request.url.path
        if path.startswith("/api/v1/train/") and user.direction not in ("train", "both"):
            raise HTTPException(
                403, "Недостаточно прав для изменения поездного раздела"
            )
        loco_paths = (
            "/api/v1/cases",
            "/api/v1/equipment",
        )
        if user.direction == "train" and any(path.startswith(p) for p in loco_paths):
            raise HTTPException(
                403, "Недостаточно прав для изменения локомотивного раздела"
            )
    session.info["actor_id"] = user.id
    return user  # type: ignore[valid-type]


async def require_superadmin(
    current_user: Annotated[User, Depends(get_current_user)],
) -> User:
    """Доступ только для superadmin"""
    if current_user.role != "superadmin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Недостаточно прав. Требуется роль superadmin",
        )
    return current_user


async def require_can_edit_case(
    case_id: int,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
) -> tuple[User, RepairCaseEquipment | None]:
    """
    Разрешает редактирование только:
    - superadmin для любого случая
    - создателю случая (по полю user_id)
    - редакторам, которым назначен взаимный доступ с владельцем случая
    """
    stmt = (
        select(RepairCaseEquipment)
        .options(selectinload(RepairCaseEquipment.user))
        .where(RepairCaseEquipment.id == case_id)
    )
    result = await session.execute(stmt)
    case = result.scalar_one_or_none()

    if not case:
        return current_user, None

    if not UserAccessService.direction_allowed(current_user, case.direction):
        raise HTTPException(403, "Недостаточно прав для изменения чужого раздела")
    if await UserAccessService.can_edit_scoped_case(session, current_user, case):
        return current_user, case

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Вы можете редактировать только свои случаи или случаи своей команды",
    )


async def require_editor_or_superadmin(
    current_user: Annotated[User, Depends(get_current_user)],
) -> User:
    """Доступ для editor и superadmin"""
    if current_user.role not in ("editor", "superadmin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Editor or superadmin access required",
        )
    return current_user


async def require_viewer_or_higher(
    current_user: Annotated[User, Depends(get_current_user)],
) -> User:
    """Доступ для всех авторизованных пользователей (viewer, editor, superadmin)"""
    return current_user


async def require_can_edit_file_case(
    file_id: int,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
) -> tuple[User, RepairCaseEquipment]:
    """
    Разрешает удаление файла только:
    - superadmin для любого файла
    - создателю случая, к которому привязан файл
    - напарнику с разрешённым перекрёстным доступом к случаю
    """
    # 1. Найти файл и case_id
    case_file = await FileManagementService.get_file_by_id(session, file_id)

    if not case_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="File not found",
        )

    case_id = case_file.case_id

    # 2. Получить Case для авторизации
    current_user, case = await require_can_edit_case(case_id, session, current_user)
    if not case:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Associated case not found",
        )

    return current_user, case


async def require_loco_case(
    request: Request,
    session: Annotated[AsyncSession, Depends(get_db)],
    _user: Annotated[User, Depends(require_viewer_or_higher)],
):
    """Не допускает поездной ID в локомотивные операции и карточки"""
    raw_case_id = request.path_params.get("case_id")
    if raw_case_id is not None:
        try:
            case_id = int(raw_case_id)
        except (ValueError, TypeError):
            raise HTTPException(422, "Некорректный ID случая") from None
        if case_id <= 0:
            raise HTTPException(422, "Некорректный ID случая")
        direction = await session.scalar(
            select(RepairCaseEquipment.direction).where(
                RepairCaseEquipment.id == case_id
            )
        )
        if direction != "loco":
            raise HTTPException(404, "Локомотивный случай не найден")
