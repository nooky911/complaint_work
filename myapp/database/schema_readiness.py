"""Проверка установленной схемы без автоматического изменения базы"""

import ast
import asyncio
import re
from collections.abc import Sequence
from typing import cast as type_cast

from sqlalchemy import CheckConstraint, Integer, Table, cast, func, inspect, select
from sqlalchemy.dialects.postgresql import ARRAY, ENUM
from sqlalchemy.dialects.postgresql.base import PGInspector
from sqlalchemy.engine import Connection
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.ext.asyncio import AsyncConnection

from myapp.database.base import Base, engine
from myapp.database.query_builders.expressions import build_status_subquery
from myapp.database.query_builders.profile_case_queries import (
    CAPTURE_DAILY_BASELINE,
    CASE_COUNTER_ROWS,
    CASE_ENTRIES,
    case_stats_query,
    DAILY_BASELINES,
)
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.user import User


def _direction_check_tree(expression: str) -> str | None:
    """Сравниваем структуру CHECK без выполнения SQL: Postgres разворачивает IN в = ANY(ARRAY)"""

    def lower_sql(match: re.Match[str]) -> str:
        value = match.group(0)
        return value if value.startswith("'") else value.lower()

    def array_to_in(match: re.Match[str]) -> str:
        return " in (" + (match.group(1) or match.group(2) or "") + ")"

    # Метки enum и направления регистрозависимы: приводим к нижнему регистру только SQL.
    source = re.sub(r"'(?:''|[^'])*'|[^']+", lower_sql, expression)
    source = " ".join(source.split())
    source = re.sub(r"::(?:character varying|varchar|text|(?:public\.)?user_role)(?:\[])?", "", source)
    # Захватываем только парные скобки ANY; не затрагиваем внешнюю группировку AND/OR.
    source = re.sub(
        r"=\s*any\s*\(\s*(?:\(\s*array\[([^]]+)]\s*\)|array\[([^]]+)])\s*\)",
        array_to_in,
        source,
    )
    source = re.sub(r"(?<![!<>=])=(?!=)", "==", source.replace("<>", "!="))
    try:
        return ast.dump(ast.parse(source, mode="eval"))
    except SyntaxError:
        return None

def missing_schema_objects(connection: Connection) -> list[str]:
    """Сверяет SQLAlchemy-модели и объекты, созданные миграциями вне моделей"""
    inspector = type_cast(PGInspector, inspect(connection))
    schema = "public"
    required_tables = {
        table.name: set(table.columns.keys()) for table in Base.metadata.tables.values()
    }
    required_tables[CASE_ENTRIES.name] = set(CASE_ENTRIES.columns.keys())
    required_tables[DAILY_BASELINES.name] = set(DAILY_BASELINES.columns.keys())
    required_tables["case_overdue_notice_state"] = {
        "case_id",
        "user_id",
        "status",
        "last_sent_on",
    }
    columns = inspector.get_multi_columns(
        schema=schema, filter_names=list(required_tables)
    )
    missing: list[str] = []
    for table, names in sorted(required_tables.items()):
        table_columns = columns.get((schema, table))
        if table_columns is None:
            missing.append(f"{schema}.{table}")
            continue
        missing.extend(
            f"{schema}.{table}.{name}"
            for name in sorted(names - {col["name"] for col in table_columns})
        )

    view = CASE_COUNTER_ROWS.name
    if view not in inspector.get_view_names(schema=schema):
        missing.append(f"{schema}.{view}")
    else:
        view_columns = {col["name"] for col in inspector.get_columns(view, schema=schema)}
        missing.extend(
            f"{schema}.{view}.{name}"
            for name in sorted(set(CASE_COUNTER_ROWS.columns.keys()) - view_columns)
        )
    if not inspector.has_sequence("case_task_number_seq", schema=schema):
        missing.append(f"{schema}.case_task_number_seq")

    user_table = type_cast(Table, User.__table__)
    role_type = type_cast(ENUM, user_table.c.role.type)
    roles = next(
        (e["labels"] for e in inspector.get_enums(schema=schema) if e["name"] == role_type.name),
        [],
    )
    missing.extend(f"{schema}.{role_type.name}.{label}" for label in role_type.enums if label not in roles)
    if (schema, "users") in columns:
        name = "ck_user_direction"
        expected = next(
            c for c in user_table.constraints
            if isinstance(c, CheckConstraint) and c.name == name
        )
        direction_constraint = next(
            (c for c in inspector.get_check_constraints("users", schema=schema) if c["name"] == name),
            None,
        )
        if (
            direction_constraint is None
            or (direction_constraint.get("dialect_options") or {}).get("not_valid")
            or _direction_check_tree(direction_constraint["sqltext"]) != _direction_check_tree(str(expected.sqltext))
        ):
            missing.append(f"{schema}.users.{name}")
    return missing


def _check_error(missing: Sequence[str]) -> RuntimeError:
    return RuntimeError(
        "База данных не готова к этой версии. Отсутствуют или несовместимы: "
        + ", ".join(missing)
        + ". Примените нужные миграции по README.md и повторите проверку."
    )


async def validate_schema(connection: AsyncConnection) -> None:
    """Проверяет структуру и сигнатуры функций без вызова их тел"""
    missing = await connection.run_sync(missing_schema_objects)
    if missing:
        raise _check_error(missing)

    status_checks = (
        ("public.get_user_case_stats", case_stats_query(0, "loco").limit(0)),
        ("public.get_scoped_case_stats", select(func.public.get_scoped_case_stats(
            "loco", cast([], ARRAY(Integer)), cast([], ARRAY(Integer)), 0
        )).limit(0)),
        (
            "calculate_case_status",
            select(RepairCaseEquipment.id, build_status_subquery("loco")).limit(0),
        ),
        (
            "calculate_train_case_status",
            select(RepairCaseEquipment.id, build_status_subquery("train")).limit(0),
        ),
        (
            "public.capture_profile_case_daily_baseline",
            CAPTURE_DAILY_BASELINE.limit(0),
        ),
    )
    for name, stmt in status_checks:
        try:
            async with connection.begin_nested():
                await connection.execute(stmt)
        except ProgrammingError:
            missing.append(name)
    if missing:
        raise _check_error(missing)


async def check_database_schema() -> None:
    """Останавливает запуск API, если схему требуется обновить"""
    async with engine.connect() as connection:
        await validate_schema(connection)


if __name__ == "__main__":
    try:
        asyncio.run(check_database_schema())
    except RuntimeError as error:
        raise SystemExit(str(error)) from None
    print("Схема базы данных готова.")
