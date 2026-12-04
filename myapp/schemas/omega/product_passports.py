from datetime import date, datetime
from typing import Any, Literal, TypedDict
from pydantic import BaseModel, ConfigDict, Field

from myapp.schemas.cases import PassportLinkInput


class PassportPositionContext(TypedDict):
    """Расположение экземпляра в дереве паспорта"""

    section: int
    section_name: str
    bogie_id: int | None
    kp: int | None
    side: str | None
    position: str | None
    caption: str
    path: str


class PassportFileList(TypedDict):
    """Файлы и состояние загрузки для одного экземпляра оборудования"""

    instance_key: str
    files: list[dict[str, Any]]
    omega_error: str | None
    direction: str


class ProductPassportModelResponse(BaseModel):
    """Модель техники, для которой есть паспорта"""

    id: int
    name: str


class SelectivePassportCandidate(BaseModel):
    """Доступный для загрузки паспорт из Omega"""

    root_code: int
    omega_name: str


class SelectivePassportRequest(BaseModel):
    """Выбранная модель и корень паспорта для загрузки"""

    direction: Literal["loco", "train"]
    model_id: int = Field(gt=0)
    root_code: int = Field(gt=0)


class ProductPassportSearchItem(BaseModel):
    """Краткие данные паспорта для результата поиска"""

    id: int
    product_number: str
    omega_name: str


class ProductPassportNodeResponse(BaseModel):
    """Узел сохранённого дерева паспорта"""

    id: int
    parent_id: int | None
    tree_name: str
    full_name: str | None
    article: str | None
    designation: str | None
    serial_number: str | None
    manufacture_date: date | str | None
    install_date: date | None
    manufacturer: str | None
    supplier: str | None
    supplier_id: int | None
    equipment_id: int | None
    version: int = 1
    has_history: bool = False
    direction: str = "loco"


class ProductPassportResponse(BaseModel):
    """Паспорт с импортированными узлами"""

    id: int
    product_type: str
    locomotive_model_id: int | None = None
    locomotive_model_name: str | None = None
    train_model_id: int | None = None
    train_model_name: str | None = None
    direction: str = "loco"
    product_number: str
    omega_name: str
    commissioned_at: date | None
    imported_at: datetime
    nodes: list[ProductPassportNodeResponse]

    model_config = ConfigDict(from_attributes=True)


class PassportReplacementPreview(BaseModel):
    """Данные для расчёта состава замены по случаю"""

    fault_date: date | None = None
    section_mask: int
    component_equipment_id: int
    element_equipment_id: int | None = None
    repair_type_id: int
    case_id: int | None = None
    passport_links: list[PassportLinkInput]


class RemovedPassportCorrection(BaseModel):
    """Исправление номера и даты снятого экземпляра в сохранённой замене"""

    model_config = ConfigDict(extra="forbid")
    expected_case_revision: int = Field(ge=1)
    reason: str = Field(min_length=1, max_length=2000)
    serial_number: str | None = Field(default=None, max_length=255)
    manufacture_date_text: str | None = Field(default=None, max_length=100)


class PassportCorrection(BaseModel):
    """Данные ручного исправления позиции паспорта"""

    expected_version: int
    case_fault_date: date | None = None
    case_id: int | None = Field(default=None, gt=0)
    expected_case_revision: int | None = Field(default=None, ge=1)
    preserve_existing_files: bool | None = None
    reason: str = Field(min_length=1, max_length=2000)
    equipment_id: int | None = None
    serial_number: str | None = Field(default=None, max_length=255)
    manufacture_date_text: str | None = Field(default=None, max_length=100)
