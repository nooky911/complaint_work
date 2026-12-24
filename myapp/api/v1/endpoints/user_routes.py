from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Response, UploadFile, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from myapp.api.v1.endpoints.auth_routes import set_access_cookie
from myapp.auth.dependencies import get_current_user, require_superadmin
from myapp.auth.tokens import case_avatar_claims, decode_token
from myapp.database.base import get_db
from myapp.models.repair_case_equipment import RepairCaseEquipment as Case
from myapp.models.user import User
from myapp.schemas.users import (
    CurrentUserProfile,
    UserPasswordChange,
    UserResponse,
)
from myapp.services.personal_account.case_control import require_visible_notes_case
from myapp.services.personal_account.case_task_views import can_view_task_photo
from myapp.services.personal_account.profile_photo import (
    MAX_PHOTO_BYTES,
    photo_path,
    read_thumbnail,
    save_photo,
)
from myapp.services.user_access_service import UserAccessService
from myapp.services.user_service import UserService


router = APIRouter(prefix="/users", tags=["Пользователь"])


@router.get(
    "/me",
    response_model=CurrentUserProfile,
    status_code=status.HTTP_200_OK,
    summary="Получить профиль",
)
async def get_me(
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
) -> CurrentUserProfile:
    """Получает профиль текущего авторизованного пользователя"""
    return await UserService.get_profile(session, current_user)


@router.get("/me/case-notes/{case_id}/task-photos/{person_id}")
async def get_case_task_photo(
    case_id: int,
    person_id: int,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
    thumbnail: bool = False,
    version: str | None = None,
    accept: Annotated[str | None, Header()] = None,
    if_none_match: Annotated[str | None, Header()] = None,
) -> Response:
    """Возвращает фото участника доступной задачи"""
    await require_visible_notes_case(session, current_user, case_id)
    if not await can_view_task_photo(session, current_user, case_id, person_id):
        raise HTTPException(404, "Фото недоступно")
    if thumbnail:
        return await profile_thumbnail_response(person_id, version, accept, if_none_match)
    return await profile_photo_response(person_id)


@router.get("/me/case-owner-photos/{case_id}/{person_id}")
async def get_case_owner_photo(
    case_id: int,
    person_id: int,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
    thumbnail: bool = False,
    version: str | None = None,
    grant: str | None = None,
    accept: Annotated[str | None, Header()] = None,
    if_none_match: Annotated[str | None, Header()] = None,
) -> Response:
    """Возвращает фото указанного ответственного доступного случая"""
    if current_user.restricted_access:
        raise HTTPException(403, "Недостаточно прав")
    if grant is None:
        await require_visible_notes_case(session, current_user, case_id)
    else:
        claims = decode_token(grant)
        expected = case_avatar_claims(current_user, case_id, person_id)
        if claims is None or any(claims.get(key) != value for key, value in expected.items()):
            raise HTTPException(404, "Фото недоступно")
    case = await session.get(Case, case_id)
    if case is None or case.user_id != person_id:
        raise HTTPException(404, "Фото недоступно")
    if thumbnail:
        return await profile_thumbnail_response(person_id, version, accept, if_none_match)
    return await profile_photo_response(person_id)


@router.get("/me/shared-editor-photos/{person_id}")
async def get_shared_editor_photo(
    person_id: int,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
    version: str | None = None,
    accept: Annotated[str | None, Header()] = None,
    if_none_match: Annotated[str | None, Header()] = None,
) -> Response:
    """Возвращает миниатюру редактора с взаимным доступом"""
    if current_user.restricted_access or current_user.role != "editor":
        raise HTTPException(403, "Недостаточно прав")
    partner_id = await session.scalar(
        UserAccessService.partner_ids(current_user.id).where(User.id == person_id)
    )
    if partner_id != person_id:
        raise HTTPException(404, "Фото недоступно")
    return await profile_thumbnail_response(person_id, version, accept, if_none_match)


@router.get("/me/photo", summary="Получить своё фото профиля")
async def get_profile_photo(
    current_user: Annotated[User, Depends(get_current_user)],
    thumbnail: bool = False,
    accept: Annotated[str | None, Header()] = None,
    if_none_match: Annotated[str | None, Header()] = None,
) -> Response:
    """Возвращает фото только текущего пользователя"""
    if thumbnail:
        return await profile_thumbnail_response(current_user.id, None, accept, if_none_match)
    return await profile_photo_response(current_user.id)


async def profile_thumbnail_response(
    user_id: int,
    version: str | None,
    accept: str | None = None,
    if_none_match: str | None = None,
) -> Response:
    """Возвращает миниатюру или подтверждает версию после проверки доступа"""
    headers = {
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Vary": "Accept, Cookie",
    }
    as_image = accept == "image/png" and version is None
    cached_tags = tuple(tag.strip().removeprefix("W/") for tag in (if_none_match or "").split(","))
    try:
        current, image = await run_in_threadpool(
            read_thumbnail, user_id, version, as_image=as_image, cached_tags=cached_tags,
        )
    except FileNotFoundError:
        return Response(status_code=204, headers=headers)
    if as_image:
        headers.update({"Cache-Control": "private, no-cache", "ETag": f'"{current}"'})
        if image is None:
            return Response(status_code=304, headers=headers)
        return Response(image, media_type="image/png", headers=headers)
    if version is None:
        return JSONResponse(current, headers=headers)
    if image is None:
        return Response(status_code=412, headers=headers)
    return Response(image, media_type="image/png", headers=headers)


async def profile_photo_response(user_id: int) -> Response:
    """Возвращает сохранённое фото пользователя"""
    headers = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}
    try:
        content = await run_in_threadpool(photo_path(user_id).read_bytes)
    except FileNotFoundError:
        return Response(status_code=204, headers=headers)
    return Response(content, media_type="image/png", headers=headers)


@router.put("/me/photo", status_code=204, summary="Заменить своё фото профиля")
async def update_profile_photo(
    file: UploadFile,
    current_user: Annotated[User, Depends(get_current_user)],
) -> Response:
    """Сохраняет новое фото только текущего пользователя"""
    content = await file.read(MAX_PHOTO_BYTES + 1)
    if len(content) > MAX_PHOTO_BYTES:
        raise HTTPException(413, "Фото должно быть не больше 5 МБ")
    try:
        await run_in_threadpool(save_photo, current_user.id, content)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return Response(status_code=204)


@router.delete("/me/photo", status_code=204, summary="Удалить своё фото профиля")
async def delete_profile_photo(
    current_user: Annotated[User, Depends(get_current_user)],
) -> Response:
    """Удаляет фото текущего пользователя, если оно существует"""
    await run_in_threadpool(photo_path(current_user.id).unlink, missing_ok=True)
    return Response(status_code=204)


@router.post(
    "/me/password",
    status_code=status.HTTP_200_OK,
    summary="Смена пароля",
    response_description="Успешное изменение пароля",
)
async def change_user_password(
    password_data: UserPasswordChange,
    response: Response,
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
):
    """Меняет пароль и сохраняет сеанс только в текущем браузере"""
    try:
        user = await UserService.change_password(session, current_user, password_data)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e

    set_access_cookie(response, user)
    return {"detail": "Пароль успешно изменен"}


@router.get(
    "/",
    response_model=list[UserResponse],
    summary="Список всех активных пользователей",
)
async def get_users_list(
    session: Annotated[AsyncSession, Depends(get_db)],
    _admin: Annotated[User, Depends(require_superadmin)],
):
    """Возвращает список всех доступных пользователей"""
    return await UserService.get_all_active_users(session)
