import asyncio
import io
import urllib.parse
from datetime import datetime
from pathlib import Path
from sqlalchemy.ext.asyncio import AsyncSession

from myapp.loco.query_builders import build_filtered_case_stmt
from myapp.loco.schemas.filters import CaseFilterParams
from myapp.services.case_workbook import CaseWorkbook
from myapp.services.passports.passport_case_service import PassportCaseService


class ExportService:

    TEMPLATE_PATH = (
        Path(__file__).resolve().parents[3] / "template_excel/template_loco.xlsx"
    )

    @staticmethod
    async def get_cases_export_stream(
        session: AsyncSession, params: CaseFilterParams, user_id: int | None = None
    ) -> tuple[io.BytesIO, str]:
        """
        Достает данные из БД, генерирует Excel и возвращает кортеж:
        (поток с файлом, закодированное имя файла)
        """
        stmt = build_filtered_case_stmt(params, include_status=False, user_id=user_id)

        result = await session.execute(stmt)
        cases = result.unique().scalars().all()

        if not cases:
            raise ValueError("Нет данных для экспорта")

        await PassportCaseService.attach_replacements(session, cases)
        file_stream = await asyncio.to_thread(
            CaseWorkbook.generate_cases_excel, cases, ExportService.TEMPLATE_PATH
        )

        date_str = datetime.now().strftime("%d_%m_%Y")
        filename = f"Выгрузка_случаев_{date_str}.xlsx"
        encoded_filename = urllib.parse.quote(filename)

        return file_stream, encoded_filename
