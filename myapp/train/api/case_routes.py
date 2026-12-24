import json
from typing import Annotated, Literal
from uuid import UUID
from fastapi.responses import StreamingResponse
from fastapi import APIRouter, Depends, Header, Query, HTTPException, Path, Response
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from datetime import date

from myapp.auth.dependencies import get_current_user, require_can_edit_case
from myapp.database.base import get_db
from myapp.auth.tokens import case_avatar_grant
from myapp.models.user import User
from myapp.models.repair_case_equipment import RepairCaseEquipment as Case
from myapp.schemas.references import CaseFilterSuggestion
from myapp.train.schemas.cases import TrainCaseInput, TrainReplacementPreview
from myapp.services import CaseValidationError
from myapp.train.services.passport_selection_service import (
    passports_for_model,
    train_passport_view,
    preview_train_replacement,
)
from myapp.train.services.export_service import export_train_cases
from myapp.train.services.case_service import TrainCaseService
from myapp.services.reference_service import ReferenceService
from myapp.services.case_lock_service import CaseLockService
from myapp.services.case_delete_service import CaseDeleteService
from myapp.train.services.filter_service import train_case_numbers, train_filter_options, train_filter_suggestions

router = APIRouter(prefix="/train", tags=["Электропоезда"])
Session = Annotated[AsyncSession, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]
LeaseHeader = Annotated[UUID, Header(alias="X-Case-Lease")]


@router.get("/references")
async def references(session: Session, user: CurrentUser):
    """Возвращает общие справочники и отдельное поездное дерево оборудования"""
    return await ReferenceService.get_train_case_form_references(session)


@router.get("/passports")
async def passports(session: Session, user: CurrentUser, model_id: int = Query(gt=0)):
    """Предлагает только номера поездов с уже загруженным паспортом"""
    return await passports_for_model(session, model_id)


@router.post("/passports/{passport_id}/replacement-preview")
async def replacement_preview(
    passport_id: int, data: TrainReplacementPreview, session: Session, user: CurrentUser
):
    """Показывает заменяемую ветку вместе с детьми через общий паспортный механизм"""
    if user.role not in ("editor", "superadmin"):
        raise HTTPException(403, "Недостаточно прав")
    try:
        return await preview_train_replacement(session, passport_id, data)
    except CaseValidationError as exc:
        raise HTTPException(409 if exc.field == "revision" else 422, str(exc)) from exc


@router.get("/passports/{passport_id}")
async def passport_nodes(
    passport_id: int,
    session: Session,
    user: CurrentUser,
    wagon_node_ids: Annotated[str, Query(pattern=r"^([0-9]+(,[0-9]+)*)?$")] = "",
    fault_date: date | None = None,
    case_id: int | None = None,
):
    """Возвращает вагоны и экземпляры оборудования выбранного поездного паспорта"""
    result = await train_passport_view(
        session,
        passport_id,
        [int(value) for value in wagon_node_ids.split(",") if value],
        fault_date,
        case_id,
    )
    if result is None:
        raise HTTPException(404, "Поездной паспорт не найден")
    return result


def _parse_filters(filters: str) -> dict:
    """Разбирает общий JSON-параметр списка, экспорта и вариантов фильтров"""
    values = json.loads(filters)
    if not isinstance(values, dict):
        raise CaseValidationError("filters", "Некорректные фильтры")
    return values


@router.get("/cases")
async def list_cases(
    session: Session,
    user: CurrentUser,
    response: Response,
    page: int = Query(1, ge=1),
    search: str = Query("", max_length=10, pattern=r"^[0-9]*$"),
    limit: int = Query(25, ge=1, le=100),
    sort_order: Literal["asc", "desc"] = "desc",
    filters: Annotated[str, Query(max_length=20000)] = "{}",
):
    """Показывает поездные случаи с поиском по отображаемому номеру случая"""
    try:
        result = await TrainCaseService.list_cases(
            session, user, _parse_filters(filters), page, limit, sort_order, search
        )
    except (json.JSONDecodeError, CaseValidationError) as exc:
        raise HTTPException(422, "Некорректные фильтры") from exc
    for case in result["items"]:
        case["owner_avatar_grant"] = case_avatar_grant(user, case["id"], case["user_id"])
    response.headers["Cache-Control"] = "private, no-store"
    return result


@router.get("/case-numbers")
async def case_numbers(
    session: Session,
    user: CurrentUser,
    search: str = Query("", max_length=10, pattern=r"^[0-9]*$"),
    limit: int = Query(50, ge=1, le=100),
):
    """Возвращает отображаемые номера поездных случаев для общего выпадающего поиска"""
    return await train_case_numbers(session, search, limit)


# Экспорт поездных случаев
@router.get("/export")
async def export_cases(
    session: Session,
    user: CurrentUser,
    filters: Annotated[str, Query(max_length=20000)] = "{}",
    search: str = Query("", max_length=10, pattern=r"^[0-9]*$"),
):
    """Скачивает поездной Excel по фильтрам списка от старых случаев к новым"""
    try:
        stream, filename = await export_train_cases(
            session, _parse_filters(filters), search, user.id
        )
    except (ValueError, TypeError) as error:
        raise HTTPException(
            404 if str(error) == "Нет данных для экспорта" else 422, str(error)
        )
    return StreamingResponse(
        stream,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename*=utf-8''{filename}"},
    )


@router.get("/cases/{case_id}")
async def detail(case_id: int, session: Session, user: CurrentUser):
    """Открывает общую карточку с поездным расширением"""
    case = await TrainCaseService.get(session, case_id, user)
    case["owner_avatar_grant"] = case_avatar_grant(user, case_id, case["user_id"])
    return case


@router.post("/cases", status_code=201)
async def create(data: TrainCaseInput, session: Session, user: CurrentUser):
    """Создаёт поездной случай с общими документами"""
    return await save_case(session, data, user)


@router.put("/cases/{case_id}")
async def update(
    case_id: Annotated[int, Path(gt=0)],
    data: TrainCaseInput,
    session: Session,
    user: CurrentUser,
    lease_token: Annotated[UUID | None, Header(alias="X-Case-Lease")] = None,
):
    """Сохраняет полный поездной случай независимо от открытой вкладки"""
    return await save_case(session, data, user, case_id, lease_token=lease_token)


@router.post("/cases/{case_id}/lock")
async def lock(case_id: int, session: Session, user: CurrentUser, lease_token: LeaseHeader):
    """Использует существующую блокировку общей записи случая"""
    case = await TrainCaseService.get(session, case_id, user)
    if not case["can_edit"]:
        raise HTTPException(403, "Недостаточно прав")
    try:
        await CaseLockService.lock_case(session, case_id, user.id, lease_token=lease_token)
    except ValueError as exc:
        raise HTTPException(423, str(exc)) from exc
    return await TrainCaseService.get(session, case_id, user)


@router.post("/cases/{case_id}/heartbeat")
async def heartbeat(case_id: int, session: Session, user: CurrentUser, lease_token: LeaseHeader):
    """Поддерживает блокировку только во время открытого редактирования"""
    case = await TrainCaseService.get(session, case_id, user)
    if not case["can_edit"]:
        raise HTTPException(403, "Недостаточно прав")
    try:
        await CaseLockService.heartbeat_case(session, case_id, user.id, lease_token=lease_token)
    except ValueError as exc:
        raise HTTPException(423, str(exc)) from exc
    return {"ok": True}


@router.post("/cases/{case_id}/unlock")
async def unlock(case_id: int, session: Session, user: CurrentUser, lease_token: LeaseHeader):
    """Снимает собственную блокировку при отмене или закрытии карточки"""
    await TrainCaseService.get(session, case_id, user)
    return {"ok": await CaseLockService.unlock_case(session, case_id, user.id, lease_token=lease_token)}


async def save_case(session, data, user, case_id=None, *, lease_token=None):
    """Преобразует нарушение ссылок справочников в понятную ошибку формы"""
    try:
        return await TrainCaseService.save(session, data, user, case_id, lease_token=lease_token)
    except CaseValidationError as exc:
        raise HTTPException(409 if exc.field == "revision" else 422, str(exc)) from exc
    except IntegrityError as exc:
        raise HTTPException(
            422, "Проверьте значения справочников и обязательные поля"
        ) from exc


# Удаление поездного случая
@router.delete("/cases/{case_id}", status_code=204)
async def delete_case(
    case_id: int,
    expected_revision: Annotated[int, Query(ge=1)],
    session: Session,
    user_and_case: Annotated[tuple[User, Case | None], Depends(require_can_edit_case)],
):
    """Удаляет поездной случай через общую очистку файлов и истории паспорта"""
    user, case = user_and_case
    if case is not None and case.direction != "train":
        raise HTTPException(404, "Поездной случай не найден")
    await CaseDeleteService.delete_case(
        session, case_id, user.id, direction="train", expected_revision=expected_revision
    )


# Варианты фильтров поездных случаев
@router.get("/filter-options")
async def filter_options(
    session: Session,
    user: CurrentUser,
    filters: Annotated[str, Query(max_length=20000)] = "{}",
    compact: bool = False,
):
    """Возвращает варианты поездных фильтров с учётом выбранных условий"""
    try:
        return await train_filter_options(session, _parse_filters(filters), user.id, compact=compact)
    except (ValueError, TypeError):
        raise HTTPException(422, "Некорректные фильтры")


@router.get("/filter-suggestions", response_model=list[CaseFilterSuggestion])
async def filter_suggestions(
    session: Session,
    user: CurrentUser,
    field: Annotated[str, Query(min_length=1, max_length=50)],
    q: Annotated[str, Query(max_length=100)],
    filters: Annotated[str, Query(max_length=20000)] = "{}",
):
    """Ищет до двадцати точных значений поездного фильтра по части строки"""
    if user.restricted_access:
        raise HTTPException(403, "Недостаточно прав")
    query = q.strip()
    if len(query) < 2:
        raise HTTPException(422, "Введите не менее двух символов")
    try:
        return await train_filter_suggestions(session, field, query, _parse_filters(filters), user.id)
    except (ValueError, TypeError) as error:
        raise HTTPException(422, "Некорректное поле или фильтры") from error
