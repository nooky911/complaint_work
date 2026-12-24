from typing import Annotated, Literal
from pydantic import Field, BaseModel, ConfigDict, model_validator
from myapp.schemas.omega.omega_stock import OmegaStockCaseFilterRequest
from datetime import date
from uuid import UUID


class CaseTaskFilters(BaseModel):
    """Общие параметры задач для списка случаев обоих направлений"""

    task_kind: list[Literal["execution", "assignment"]] = Field(default_factory=list)
    task_status: list[Literal["active", "overdue", "review", "rework", "completed", "terminated"]] = Field(
        default_factory=list
    )
    task_recipient_id: list[Annotated[int, Field(gt=0, le=2_147_483_647)]] = Field(
        default_factory=list
    )
    my_reminders: bool | None = None

    def status_scope(self):
        """Снимает отбор по видам для поиска статусов задач в доступных случаях"""
        return self.model_copy(update={"task_kind": [], "my_reminders": False})


class CaseTaskInput(BaseModel):
    """Данные задачи или личного напоминания"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    request_id: UUID
    message: str = Field(min_length=1, max_length=2000)
    reminder_date: date
    kind: Literal["reminder", "task"] | None = None
    recipient_ids: list[Annotated[int, Field(gt=0)]] = Field(
        default_factory=list, max_length=200
    )

    observer_ids: list[Annotated[int, Field(gt=0, le=2_147_483_647)]] | None = Field(
        default=None, max_length=200
    )

    @model_validator(mode="after")
    def require_recipient(self):
        """Проверяет, что выбран хотя бы один получатель"""
        if self.observer_ids and (self.kind == "reminder" or set(self.observer_ids) & set(self.recipient_ids)):
            raise ValueError("Наблюдатели доступны только для задач и выбираются отдельно от исполнителей")
        if self.kind == "reminder" and self.recipient_ids:
            raise ValueError("Напоминание можно создать только себе")
        if self.kind != "reminder" and not self.recipient_ids:
            raise ValueError("Выберите получателя задачи")
        return self


class TaskCaseSelection(BaseModel):
    """Выбранные случаи одного направления"""

    direction: Literal["loco", "train"]
    case_ids: set[Annotated[int, Field(gt=0, le=2_147_483_647)]] = Field(min_length=1)


class MultiCaseTaskInput(TaskCaseSelection):
    """Данные общего назначения на выбранные случаи"""

    task: CaseTaskInput


class CaseTaskRef(BaseModel):
    """Идентификатор записи в пределах автора"""

    author_id: int = Field(gt=0)
    request_id: UUID
    expected_revision: int = Field(gt=0)


class CaseTaskUpdate(CaseTaskInput, CaseTaskRef):
    """Изменения существующей записи с её автором"""


class CaseTaskCompletion(BaseModel):
    """Результат выполнения поручения"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    task_id: int = Field(gt=0)
    expected_revision: int = Field(gt=0)
    claim_token: UUID | None = None
    action: Literal["submit", "return", "accept", "terminate"] = "submit"
    message: str = Field(min_length=1, max_length=2000)


class CaseTaskClaim(BaseModel):
    """Начало или отмена исполнения для назначенного сотрудника"""

    task_id: int = Field(gt=0)
    expected_revision: int = Field(gt=0)
    claim_token: UUID
    action: Literal["acquire", "renew", "release"]


class CaseTaskCounts(BaseModel):
    """Счётчики активных задач текущего пользователя в строке списка"""

    incoming: int = 0
    outgoing: int = 0


class CaseControlInput(BaseModel):
    """Новое состояние личной отметки"""

    enabled: bool


class CaseNoteFields(BaseModel):
    """Общие поля личной отметки и задач при сохранении случая"""

    on_control: bool | None = None
    task: CaseTaskInput | None = None
    reminder: CaseTaskInput | None = None
    new_tasks: list[CaseTaskInput] = Field(default_factory=list)
    task_updates: list[CaseTaskUpdate] = Field(default_factory=list)
    task_deletions: list[CaseTaskRef] = Field(default_factory=list)
    task_completions: list[CaseTaskCompletion] = Field(default_factory=list)


class CaseNotesInput(CaseNoteFields):
    """Изменения личной отметки и задач"""

    task_claim: CaseTaskClaim | None = None

class TaskCasePickerRequest(OmegaStockCaseFilterRequest):
    """Фильтры и поисковые строки для выбора случая задачи"""

    direction: Literal["loco", "train"]
    owner_ids: list[Annotated[int, Field(gt=0)]] = Field(default_factory=list)
    search: dict[
        Literal["display_number", "locomotive", "equipment", "serial"],
        Annotated[str, Field(max_length=100)],
    ] = Field(default_factory=dict)
    overdue: bool = False
