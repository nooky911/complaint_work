import re
from typing import Annotated
from pydantic import AfterValidator, BaseModel, ConfigDict, Field


class MalfunctionUpdate(BaseModel):
    """Схема для редактирования неисправности"""

    defect_name: str | None = None


class MalfunctionResponse(BaseModel):
    """Схема для отображения неисправности в ответе"""

    id: int
    defect_name: str
    model_config = ConfigDict(from_attributes=True)


class MalfunctionAttachRequest(BaseModel):
    """Схема для добавления неисправностей"""

    malfunction_ids: list[int] = []
    new_names: list[str] = []


class SupplierUpdate(BaseModel):
    """Схема обновления Поставщика"""

    supplier_name: str | None = None


class SupplierResponse(BaseModel):
    """Схема для ответа при редактировании Поставщика"""

    id: int
    supplier_name: str

    model_config = ConfigDict(from_attributes=True)


class SupplierCreate(BaseModel):
    """Схема для создания Поставщика уже у имеющегося оборудования"""

    supplier_name: str


def validate_equipment_name(value):
    """Запрещает пробельные символы в наименованиях классификатора"""
    if re.search(r"\s", value):
        raise ValueError('В наименовании оборудования используйте "_" вместо пробелов')
    return value


EquipmentName = Annotated[str, AfterValidator(validate_equipment_name)]


class CatalogItemData(BaseModel):
    """Наименование, родитель и явный поставщик позиции"""

    name: EquipmentName = Field(min_length=1, max_length=1000)
    parent_id: int | None = None
    supplier_id: int | None = None


class CatalogNameData(BaseModel):
    """Название создаваемой или переименовываемой записи"""

    name: str = Field(min_length=1, max_length=255)


class CopyMalfunctionsData(BaseModel):
    """Источник связей из оборудования того же направления"""

    source_equipment_id: int = Field(gt=0)


class AttachMalfunctionsData(BaseModel):
    """Набор существующих неисправностей для одной операции привязки"""

    malfunction_ids: list[int] = Field(min_length=1, max_length=1000)
