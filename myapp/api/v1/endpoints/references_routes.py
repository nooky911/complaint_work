from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.responses import JSONResponse
from pydantic import StringConstraints
from typing import Annotated
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from myapp.models.waybill_docs import ShippingProvider
from myapp.database.base import get_db
from myapp.auth.dependencies import (
    require_viewer_or_higher,
    require_superadmin,
    require_editor_or_superadmin,
)
from myapp.models.user import User
from myapp.schemas.references import (
    CaseFilterSuggestion,
    CaseFormReferencesResponse,
    EquipmentManagementReferencesResponse,
    LocomotiveNumberItem,
)
from myapp.loco.schemas.filters import CaseFilterParams, FilterOptionsParams, FilterOptionsResponse
from myapp.services.reference_service import ReferenceService
from myapp.loco.services.case_data_service import LocoCaseDataService
from myapp.loco.services.filter_options_service import FilterOptionsService
from myapp.services import CaseValidationError


router = APIRouter(prefix="/references", tags=["Выпадающие списки"])


@router.get(
    "/shipping-providers", summary="Общий справочник перевозчиков и действий ТТН"
)
async def get_shipping_providers(
    session: Annotated[AsyncSession, Depends(get_db)],
    _user: Annotated[User, Depends(require_viewer_or_higher)],
):
    """Возвращает только общий справочник ТТН без оборудования чужого направления"""
    rows = (
        await session.execute(
            select(ShippingProvider.id, ShippingProvider.name_provider).order_by(
                ShippingProvider.id
            )
        )
    ).all()
    return [dict(id=row.id, name=row.name_provider) for row in rows]


@router.get(
    "/locomotive-numbers",
    response_model=list[LocomotiveNumberItem],
    summary="Номера локомотивов выбранной модели для формы случая",
)
async def get_locomotive_numbers(
    session: Annotated[AsyncSession, Depends(get_db)],
    _user: Annotated[User, Depends(require_editor_or_superadmin)],
    locomotive_model_id: Annotated[int, Query(ge=1)],
    search: Annotated[str, Query(max_length=50)] = "",
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
):
    return await LocoCaseDataService.get_locomotive_numbers(
        session, locomotive_model_id, search, limit
    )


@router.get(
    "/case-form",
    response_model=CaseFormReferencesResponse,
    summary="Получить все справочники для формы создания/редактирования случая",
)
async def get_case_form_references(
    _current_user: Annotated[User, Depends(require_editor_or_superadmin)],
):
    return await ReferenceService.get_case_form_references()


def _options_response(options: FilterOptionsResponse, compact: bool):
    return JSONResponse(options.model_dump(mode="json", exclude_unset=True)) if compact else options


@router.get(
    "/filter-options",
    response_model=FilterOptionsResponse,
    summary="Получить опции для фильтров",
)
async def get_filter_options(
    _user: Annotated[User, Depends(require_viewer_or_higher)],
    compact: bool = False,
):
    options = await FilterOptionsService.get_filter_options(compact=compact)
    return _options_response(options, compact)


@router.get(
    "/dynamic-filter-options",
    response_model=FilterOptionsResponse,
    summary="Получить динамические опции для фильтров на основе выбранных значений",
)
async def get_dynamic_filter_options(
    _user: Annotated[User, Depends(require_viewer_or_higher)],
    params: Annotated[FilterOptionsParams, Query()],
):
    """Получить опции фильтров с учетом уже выбранных значений"""
    options = await FilterOptionsService.get_dynamic_filter_options_optimized(params, _user.id, compact=params.compact)
    return _options_response(options, params.compact)


@router.get(
    "/filter-suggestions",
    response_model=list[CaseFilterSuggestion],
    summary="Поиск вариантов локомотивного фильтра по текущему черновику",
)
async def get_filter_suggestions(
    session: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User, Depends(require_viewer_or_higher)],
    response: Response,
    field: Annotated[str, Query(max_length=100)],
    q: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100), Query()],
    filters: Annotated[str, Query(max_length=20000)] = "{}",
):
    try:
        if chr(0) in q:
            raise CaseValidationError("q", "Недопустимый символ в запросе")
        params = CaseFilterParams.from_suggestion_draft(filters, field)
        result = await FilterOptionsService.get_suggestions(session, field, q, params, user.id)
    except CaseValidationError as exc:
        raise HTTPException(422, str(exc)) from exc
    except (ValueError, RecursionError) as exc:
        raise HTTPException(422, "Некорректный черновик фильтров") from exc
    response.headers["Cache-Control"] = "private, no-store"
    return result


@router.get(
    "/management-references",
    response_model=EquipmentManagementReferencesResponse,
    summary="Получить справочники для управления оборудованием",
)
async def get_management_references(
    _admin: Annotated[User, Depends(require_superadmin)],
):
    """
    Получить необходимый набор справочников для страницы
    редактирования оборудования: неисправности, поставщики и их связи
    """
    return await ReferenceService.get_equipment_management_references()
