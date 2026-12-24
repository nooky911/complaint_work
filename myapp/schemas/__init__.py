from .cases import (
    CaseCreate,
    CaseUpdate,
    CaseList,
    PaginatedCaseListResponse,
    CaseDetail,
    SupplierPreviewRequest,
)
from .warranty import WarrantyWorkBase, WarrantyWorkResponse
from .references import AuxiliaryItem
from .waybill import WaybillDocBase, WaybillDocResponse

__all__ = [
    # Схемы для случаев
    "CaseCreate",
    "CaseUpdate",
    "CaseList",
    "PaginatedCaseListResponse",
    "CaseDetail",
    "SupplierPreviewRequest",
    # Схемы для Рекламационной работы
    "WarrantyWorkBase",
    "WarrantyWorkResponse",
    # Базовая схема для таблиц формата id, name
    "AuxiliaryItem",
    # Схемы для ТТН документов
    "WaybillDocBase",
    "WaybillDocResponse",
]
