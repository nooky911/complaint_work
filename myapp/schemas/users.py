from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field, field_validator
from typing import Literal


class UserBase(BaseModel):
    """Базовая схема пользователя"""

    login: str
    role: str
    full_name: str | None = None
    is_active: bool = True


class UserResponse(UserBase):
    """Схема ответа с данными пользователя"""

    id: int
    created_at: datetime
    partner_ids: list[int] = Field(default_factory=list)
    edit_team_id: int | None = None
    direction: Literal["loco", "train", "both"] = "loco"
    can_manage_equipment: bool = False
    restricted_access: bool = False
    allowed_rc_names: list[str] = Field(default_factory=list, max_length=100)
    login: str

    model_config = ConfigDict(from_attributes=True)


class UserProfileResponse(UserResponse):
    """Профиль пользователя с рабочими контактами"""

    partner_names: list[str] = Field(default_factory=list)

    position: str | None = None
    department: str | None = None
    organization_sector: Literal["loco", "train", "none"] | None = None
    work_phone: str | None = None
    email: str | None = None


class CaseStatusRules(BaseModel):
    """Правила отображения статусов для рабочего календаря"""

    research: tuple[str, ...]
    deadlines: dict[str, tuple[str, int]]
    default_days: int
    repeat_notice: str
    repeat_types: tuple[int, ...]


class CurrentUserProfile(UserProfileResponse):
    """Данные авторизованного пользователя и правила отображения случаев"""

    case_status_rules: CaseStatusRules


class UserPasswordChange(BaseModel):
    """Схема для смены пароля"""

    old_password: str = Field(..., description="Текущий пароль пользователя")
    new_password: str = Field(..., min_length=8, description="Новый пароль")


class AdminUserData(BaseModel):
    """Данные пользователя для создания и редактирования в админ-панели"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    login: str = Field(min_length=1, max_length=50, pattern=r"^[A-Za-z0-9_.@-]+$")
    full_name: str = Field(min_length=1, max_length=255)
    role: Literal["viewer", "editor", "superadmin", "manager"] = "viewer"
    is_active: bool = True
    partner_ids: list[int] = Field(default_factory=list, max_length=500)
    leave_edit_team: bool = False
    expected_edit_team_id: int | None = Field(default=None, gt=0)
    expected_partner_team_ids: dict[int, int | None] | None = Field(default=None, max_length=500)
    direction: Literal["loco", "train", "both"] = "loco"
    can_manage_equipment: bool = False
    restricted_access: bool = False
    allowed_rc_names: list[str] = Field(default_factory=list, max_length=100)
    position: str | None = Field(default=None, max_length=255)
    department: str | None = Field(default=None, max_length=255)
    organization_sector: Literal["loco", "train", "none"] | None = None
    create_department: bool = False
    work_phone: str | None = Field(default=None, max_length=50)
    email: str | None = Field(default=None, max_length=254)

    @field_validator("position", "department", "work_phone", "email")
    @classmethod
    def empty_profile_field_to_none(cls, value: str | None) -> str | None:
        """Сохраняет пустые поля профиля как NULL"""
        return value or None


class AdminUserCreateData(AdminUserData):
    """Требует явного выбора роли и направления для нового пользователя"""

    role: Literal["viewer", "editor", "superadmin", "manager"] = Field()
    direction: Literal["loco", "train", "both"] = Field()


class AdminDepartmentStructure(BaseModel):
    """Подразделение, его родитель и назначенный руководитель"""

    model_config = ConfigDict(from_attributes=True, extra="forbid")
    name: str = Field(min_length=1, max_length=255)
    parent_name: str | None = Field(default=None, max_length=255)
    head_id: int | None = Field(default=None, gt=0)

    sector_kind: Literal["claims", "reliability"] | None = None
    sector_names: dict[str, str] | None = None


class AdminOrganizationRename(BaseModel):
    """Новое название подразделения или его сектора"""

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    department: str = Field(min_length=1, max_length=255)
    sector: Literal["loco", "train"] | None = None
    name: str = Field(min_length=1, max_length=255)


class AdminOrganizationMove(BaseModel):
    """Целевое подразделение и сектор сотрудника"""

    model_config = ConfigDict(extra="forbid")
    department: str = Field(min_length=1, max_length=255)
    organization_sector: Literal["loco", "train", "none"] | None = None
