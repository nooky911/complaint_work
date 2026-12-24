from datetime import date, datetime
from zoneinfo import ZoneInfo


BUSINESS_TIMEZONE = ZoneInfo("Asia/Yekaterinburg")


def get_business_date() -> date:
    """Возвращает текущий рабочий день по Екатеринбургу"""
    return datetime.now(BUSINESS_TIMEZONE).date()
