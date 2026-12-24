from sqlalchemy import and_, case, cast, false, func, or_, select
from sqlalchemy.sql.elements import ColumnElement
from sqlalchemy.sql.selectable import Exists
from sqlalchemy.dialects.postgresql import JSONB

from myapp.database.query_builders.expressions import regional_center_access_key
from myapp.database.query_builders.profile_case_queries import BUSINESS_DATE
from myapp.models.auxiliaries import RegionalCenter
from myapp.models.case_control import CaseControl
from myapp.models.case_task import CaseTask
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.user import User
from myapp.schemas.case_tasks import CaseTaskFilters


def control_direction_allowed():
    """Разрешает личный контроль в своём направлении или в обоих разделах"""
    return and_(
        RepairCaseEquipment.direction.in_(("loco", "train")),
        or_(
            User.role == "superadmin",
            User.direction == RepairCaseEquipment.direction,
            User.direction == "both",
        ),
    )


def controlled_by(user_id: int | None):
    """Ограничивает случаи личными отметками пользователя своего направления"""
    if user_id is None:
        return false()
    return RepairCaseEquipment.id.in_(
        select(CaseControl.case_id)
        .join(User, User.id == CaseControl.user_id)
        .where(CaseControl.user_id == user_id, control_direction_allowed())
        .correlate(RepairCaseEquipment)
    )


def task_access_query():
    """Связывает активных пользователей с доступными им случаями по направлению и РЦ"""
    return (
        select(User.id, User.full_name)
        .select_from(User)
        .join(RepairCaseEquipment, control_direction_allowed())
        .outerjoin(
            RegionalCenter, RegionalCenter.id == RepairCaseEquipment.regional_center_id
        )
        .where(
            User.is_active,
            or_(
                User.restricted_access.is_(False),
                and_(
                    RepairCaseEquipment.direction == "loco",
                    cast(User.allowed_rc_names, JSONB).has_key(
                        regional_center_access_key()
                    ),
                ),
            ),
        )
    )


def task_performer_available(case_id, performer_id) -> Exists:
    """Проверяет текущий доступ исполнителя и отдельно, и в выдаче поручений"""
    return task_access_query().where(
        RepairCaseEquipment.id == case_id, User.id == performer_id,
    ).correlate(CaseTask).exists()


def current_performer() -> ColumnElement[int | None]:
    """Скрывает истёкшие черновики, сохраняя исполнителя в истории согласования"""
    return case(
        (or_(
            CaseTask.review_state.is_not(None), CaseTask.completed_at.is_not(None),
            and_(CaseTask.claim_token.is_not(None), CaseTask.claim_until > func.statement_timestamp()),
        ), CaseTask.in_progress_by_id),
        else_=None,
    )


def visible_task_case_ids(user_id: int):
    """Проверяет доступ пользователя к случаям независимо от внешних JOIN"""
    return (
        task_access_query()
        .where(User.id == user_id)
        .with_only_columns(RepairCaseEquipment.id, maintain_column_froms=True)
        .correlate(None)
    )


def task_for_execution(user_id: int) -> ColumnElement[bool]:
    """Учитывает все поручения, назначенные сотруднику"""
    return CaseTask.recipient_id == user_id


def task_filter_recipients_query(user_id: int, direction: str):
    """Выбирает получателей, включая бывших сотрудников с историей поручений"""
    visible = visible_task_case_ids(user_id).where(
        RepairCaseEquipment.direction == direction
    )
    recipients = select(CaseTask.recipient_id).where(
        CaseTask.kind == "task",
        CaseTask.author_id == user_id,
        CaseTask.case_id.in_(visible),
    )
    return (
        select(User.id, User.full_name)
        .where(User.id.in_(recipients))
        .order_by(User.full_name, User.id)
    )


UNFINISHED_CASE_TASKS_MESSAGE = "Есть незавершенные задачи"


def case_has_unfinished_tasks(case_id: int):
    """Проверяет все открытые задачи и непрочитанные напоминания по случаю"""
    return (
        select(CaseTask.id)
        .where(
            CaseTask.case_id == case_id,
            or_(
                and_(
                    CaseTask.kind == "task",
                    CaseTask.completed_at.is_(None),
                    CaseTask.review_state.is_distinct_from("terminated"),
                ),
                and_(CaseTask.kind == "reminder", CaseTask.reminder_read_at.is_(None)),
            ),
        )
        .exists()
    )


def task_status_expression() -> ColumnElement[str]:
    """Классифицирует задачу одинаково для поиска и для вариантов статуса"""
    return case(
        (CaseTask.review_state == "terminated", "terminated"),
        (CaseTask.completed_at.is_not(None), "completed"),
        (CaseTask.review_state.is_not(None), CaseTask.review_state),
        (CaseTask.reminder_date < BUSINESS_DATE.scalar_subquery(), "overdue"),
        else_="active",
    )


def _matching_task_roles(params: CaseTaskFilters, user_id: int):
    roles = []
    if "execution" in params.task_kind:
        roles.append(task_for_execution(user_id))
    if "assignment" in params.task_kind:
        assigned = CaseTask.author_id == user_id
        if params.task_recipient_id:
            assigned = and_(
                assigned, CaseTask.recipient_id.in_(params.task_recipient_id)
            )
        roles.append(assigned)
    return or_(*roles) if roles else false()


def task_status_options_stmt(params: CaseTaskFilters, user_id: int, scoped_case_ids):
    """Фактические статусы задач с теми же правами, видом и получателями"""
    return (
        select(task_status_expression())
        .where(
            CaseTask.kind == "task",
            _matching_task_roles(params, user_id),
            CaseTask.case_id.in_(visible_task_case_ids(user_id)),
            CaseTask.case_id.in_(scoped_case_ids),
        )
        .distinct()
    )


def task_filter_conditions(params: CaseTaskFilters, user_id: int | None):
    """Фильтрует видимые случаи по выбранным видам задач и напоминаниям"""
    if not params.task_kind and not params.my_reminders:
        return []
    if user_id is None:
        return [false()]

    case_id = RepairCaseEquipment.id
    matching_kinds = []
    if params.my_reminders:
        reminders = select(CaseTask.case_id).where(
            CaseTask.kind == "reminder",
            CaseTask.author_id == user_id,
        )
        matching_kinds.append(case_id.in_(reminders))

    if params.task_kind:
        tasks = select(CaseTask.case_id).where(
            CaseTask.kind == "task", _matching_task_roles(params, user_id)
        )
        if params.task_status:
            tasks = tasks.where(task_status_expression().in_(params.task_status))
        matching_kinds.append(case_id.in_(tasks))
    return [case_id.in_(visible_task_case_ids(user_id)), or_(*matching_kinds)]
