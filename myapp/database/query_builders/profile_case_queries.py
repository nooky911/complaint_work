from sqlalchemy import (
    Date,
    Integer,
    Text,
    and_,
    Boolean,
    cast,
    column,
    func,
    or_,
    select,
    table,
)
from sqlalchemy.dialects.postgresql import JSONB

from myapp.models.repair_case_equipment import RepairCaseEquipment as Case
from myapp.models.user import User, team_member_condition

CASE_COUNTER_ROWS = table(
    "profile_case_counter_rows",
    column("id", Integer),
    column("user_id", Integer),
    column("status", Text),
    column("fault_date", Date),
    column("repair_type_id", Integer),
    column("notification_date", Date),
    column("response_letter_date", Date),
    column("claim_act_date", Date),
    column("ttn_from_rc", Text),
    column("ttn_to_supplier_date", Date),
    schema="public",
)

DAILY_BASELINES = table(
    "profile_case_daily_baselines",
    column("business_day", Date),
    column("cases", JSONB),
    schema="public",
)

BASELINE_ROWS = (
    func.jsonb_to_recordset(DAILY_BASELINES.c.cases)
    .table_valued(*(column(field.name, field.type) for field in CASE_COUNTER_ROWS.c))
    .render_derived(with_types=True)
    .lateral()
)
CASE_ENTRIES = table(
    "profile_case_entries",
    column("business_day", Date),
    column("case_id", Integer),
    column("category", Text),
    column("direction", Text),
    column("user_id", Integer),
    column("edit_team_id", Integer),
    schema="public",
)

BUSINESS_DATE = select(
    cast(func.timezone("Asia/Yekaterinburg", func.transaction_timestamp()), Date)
)
CAPTURE_DAILY_BASELINE = select(func.public.capture_profile_case_daily_baseline())

CASE_STAT_GROUPS = ("in_progress", "awaiting_research", "completed", "overdue")
CASE_STATUS_RULES = select(func.public.profile_case_rules(type_=JSONB))


def case_stats_query(user_id: int, direction: str):
    """Запрашивает готовые счётчики и статусы для перехода из профиля"""
    return select(func.public.get_user_case_stats(user_id, direction, type_=JSONB))


def case_overdue(source, business_date):
    """Проверяет просрочку строки списка или снимка по правилам профиля"""
    return func.public.profile_case_overdue(
        func.to_jsonb(source.table_valued()), business_date, type_=Boolean,
    )


def case_responsibility_condition():
    """Выбирает активного ответственного личного случая или участника его команды"""
    return or_(
        and_(Case.edit_team_id.is_(None), Case.user_id == User.id, User.is_active.is_(True)),
        and_(Case.direction == "loco", Case.edit_team_id == User.edit_team_id, team_member_condition()),
    )


def my_case_responsibility_condition(user_id: int):
    """Проверяет ответственность текущего пользователя для строки списка"""
    return (
        select(User.id)
        .where(User.id == user_id, case_responsibility_condition())
        .correlate(Case)
        .exists()
    )


def case_stat_condition(case_id, group):
    """Ограничивает список случаев выбранной группой личного кабинета"""
    flag = (
        case_overdue(CASE_COUNTER_ROWS, BUSINESS_DATE.scalar_subquery())
        if group == "overdue"
        else func.public.profile_case_category(CASE_COUNTER_ROWS.c.status) == group
    )
    return case_id.in_(select(CASE_COUNTER_ROWS.c.id).where(flag))
