import json
from typing import Literal
from pydantic import BaseModel
from pydantic import Field
from datetime import date

from myapp.schemas.case_tasks import CaseTaskFilters
from myapp.schemas.references import AuxiliaryItem, CaseFilterSuggestion, RepairTypeItem


class FilterOptionsResponse(BaseModel):
    """Справочники, которые прилетят на фронт для заполнения выпадающих списков"""

    regional_centers: list[AuxiliaryItem] = Field(default_factory=list)
    locomotive_models: list[AuxiliaryItem] = Field(default_factory=list)
    fault_discovered_at: list[AuxiliaryItem] = Field(default_factory=list)
    malfunctions: list[AuxiliaryItem] = Field(default_factory=list)
    suppliers: list[AuxiliaryItem] = Field(default_factory=list)
    repair_types: list[RepairTypeItem] = Field(default_factory=list)
    equipment_owners: list[AuxiliaryItem] = Field(default_factory=list)
    performed_by: list[AuxiliaryItem] = Field(default_factory=list)
    destinations: list[AuxiliaryItem] = Field(default_factory=list)
    components: list[AuxiliaryItem] = Field(default_factory=list)
    elements: list[AuxiliaryItem] = Field(default_factory=list)
    new_components: list[AuxiliaryItem] = Field(default_factory=list)
    new_elements: list[AuxiliaryItem] = Field(default_factory=list)
    component_serial_numbers: list[str] = Field(default_factory=list)
    element_serial_numbers: list[str] = Field(default_factory=list)
    component_serial_numbers_new: list[str] = Field(default_factory=list)
    element_serial_numbers_new: list[str] = Field(default_factory=list)
    statuses: list[str] = Field(default_factory=list)
    task_statuses: list[str] = Field(default_factory=list)
    notification_summaries: list[AuxiliaryItem] = Field(default_factory=list)
    response_summaries: list[AuxiliaryItem] = Field(default_factory=list)
    decision_summaries: list[AuxiliaryItem] = Field(default_factory=list)
    locomotive_numbers: list[str] = Field(default_factory=list)
    notification_numbers: list[str] = Field(default_factory=list)
    notification_dates: list[date] = Field(default_factory=list)
    re_notification_numbers: list[str] = Field(default_factory=list)
    re_notification_dates: list[date] = Field(default_factory=list)
    response_letter_numbers: list[str] = Field(default_factory=list)
    response_letter_dates: list[date] = Field(default_factory=list)
    claim_act_numbers: list[str] = Field(default_factory=list)
    claim_act_dates: list[date] = Field(default_factory=list)
    work_completion_act_numbers: list[str] = Field(default_factory=list)
    work_completion_act_dates: list[date] = Field(default_factory=list)
    research_documents: list[str] = Field(default_factory=list)
    research_statuses: list[AuxiliaryItem] = Field(default_factory=list)
    investigation_reasons: list[AuxiliaryItem] = Field(default_factory=list)
    shipping_providers: list[AuxiliaryItem] = Field(default_factory=list)
    from_shipping_providers: list[AuxiliaryItem] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)
    users: list[AuxiliaryItem] = Field(default_factory=list)

    # ТТН
    ttn_replacement: list[str] = Field(default_factory=list)
    ttn_from_rc: list[str] = Field(default_factory=list)
    ttn_to_supplier: list[str] = Field(default_factory=list)
    ttn_from_supplier: list[str] = Field(default_factory=list)
    ttn_replacement_dates: list[date] = Field(default_factory=list)
    ttn_from_rc_dates: list[date] = Field(default_factory=list)
    ttn_to_supplier_dates: list[date] = Field(default_factory=list)
    ttn_from_supplier_dates: list[date] = Field(default_factory=list)


class CompactFilterOptionsResponse(FilterOptionsResponse):
    """Короткая выдача с подписями уже выбранных значений для старых фильтров"""

    selected_labels: dict[str, list[CaseFilterSuggestion]] = Field(default_factory=dict)
    responsible_users: list[AuxiliaryItem] = Field(default_factory=list)


class CaseFilterParams(CaseTaskFilters):
    """Параметры фильтрации: ПО ВСЕМ ПОЛЯМ (кроме кол-ва и дат пр-ва оборудования)"""

    on_control: bool = False
    my_team_only: bool = False
    my_responsibility: bool = False
    profile_owners: list[int] | None = None
    profile_teams: list[int] | None = None
    last_editor_id: list[int] | None = None
    skip: int = Field(default=0, ge=0)
    limit: int = Field(default=50, ge=1, le=100)
    case_id: int | None = Field(default=None, gt=0)
    display_number: int | None = Field(default=None, ge=1)
    link_search: str = Field(default="", max_length=100)

    # Поля, для которых включён вариант «(Пустые)»
    empty_fields: list[str] = Field(default_factory=list)

    # Даты неисправности
    date_from: date | None = None
    date_to: date | None = None
    sort_order: str = "desc"

    # Идентификаторы (RepairCaseEquipment)
    regional_center_id: list[int] | None = None
    locomotive_model_id: list[int] | None = None
    component_equipment_id: list[int] | None = None
    element_equipment_id: list[int] | None = None
    malfunction_id: list[int] | None = None
    repair_type_id: list[int] | None = None
    supplier_id: list[int] | None = None
    equipment_owner_id: list[int] | None = None
    performed_by_id: list[int] | None = None
    destination_id: list[int] | None = None

    # Новое оборудование (установленное при ремонте)
    new_component_equipment_id: list[int] | None = None
    new_element_equipment_id: list[int] | None = None

    # Строки (RepairCaseEquipment)
    section_mask: int | None = None
    locomotive_number: list[str] | None = None
    component_serial_number_old: list[str] | None = None
    element_serial_number_old: list[str] | None = None
    component_serial_number_new: list[str] | None = None
    element_serial_number_new: list[str] | None = None
    notes: list[str] | None = None

    # Статус
    case_stat: Literal["in_progress", "awaiting_research", "completed", "overdue"] | None = None
    status: list[str] | None = None

    # --- WARRANTY WORK (Документация) ---
    notification_number: list[str] | None = None
    re_notification_number: list[str] | None = None
    response_letter_number: list[str] | None = None
    claim_act_number: list[str] | None = None
    work_completion_act_number: list[str] | None = None

    notification_date: list[date] | None = None
    re_notification_date: list[date] | None = None
    response_letter_date: list[date] | None = None
    claim_act_date: list[date] | None = None
    work_completion_act_date: list[date] | None = None

    notification_summary_id: list[int] | None = None
    response_summary_id: list[int] | None = None
    decision_summary_id: list[int] | None = None
    user_id: list[int] | None = None

    research_document: list[str] | None = None
    research_status_id: list[int] | None = None
    investigation_reason_id: list[int] | None = None

    # --- WAYBILL (ТТН) ---
    ttn_replacement: list[str] | None = None
    ttn_from_rc: list[str] | None = None
    ttn_to_supplier: list[str] | None = None
    ttn_from_supplier: list[str] | None = None

    ttn_replacement_date: list[date] | None = None
    ttn_from_rc_date: list[date] | None = None
    ttn_to_supplier_date: list[date] | None = None
    ttn_from_supplier_date: list[date] | None = None

    to_supplier_provider_id: list[int] | None = None
    from_supplier_provider_id: list[int] | None = None

    @classmethod
    def from_suggestion_draft(cls, filters: str, field: str):
        """Приводит черновик панели к обычным условиям, кроме запрашиваемого поля"""
        raw = json.loads(filters)
        if not isinstance(raw, dict):
            raise ValueError("Ожидался объект фильтров")
        empty_fields = raw.pop("empty_fields", [])
        if not isinstance(empty_fields, list) or not all(isinstance(item, str) for item in empty_fields):
            raise ValueError("Некорректные пустые поля")
        values = {}
        for key, value in raw.items():
            if key == field or value is None or value == "":
                continue
            if isinstance(value, list):
                if "__empty__" in value:
                    empty_fields.append(key)
                value = [item for item in value if item not in (None, "", "__empty__")]
            values[key] = value
        values["empty_fields"] = list(dict.fromkeys(key for key in empty_fields if key != field))
        return cls.model_validate(values)


class FilterOptionsParams(CaseFilterParams):
    """Параметры динамической панели; старым клиентам остаются все справочники"""

    compact: bool = False
