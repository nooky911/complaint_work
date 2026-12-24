class CaseDataService:
    """Общая нормализация данных случаев и заводских номеров"""

    @staticmethod
    def summarize_manual_faulty_items(data: dict, rows: list[dict], previous: list[dict]) -> None:
        """Обновляет общие поля для списка случаев, фильтров и выгрузки"""
        for role in {row["role"] for row in [*previous, *rows]}:
            role_rows = [row for row in rows if row["role"] == role]
            serials = [row["serial_number"] for row in role_rows if row["serial_number"]]
            dates = {row["manufacture_date"] for row in role_rows}
            data[f"{role}_quantity"] = sum(row["quantity"] or 1 for row in role_rows) or (
                1 if role == "component" else None
            )
            data[f"{role}_serial_number_old"] = ", ".join(serials) or None
            data[f"{role}_manufacture_date_old"] = next(iter(dates)) if len(dates) == 1 else None

    @staticmethod
    def duplicate_serials(value):
        """Уравнивает порядок номеров и варианты отсутствующего номера для обоих направлений"""
        parts = (part.strip().casefold() for part in (value or "").split(","))
        return tuple(sorted({part for part in parts if part not in ("", "б/н", "—", "-")}))
