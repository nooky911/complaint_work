from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from myapp.models.auxiliaries import LocomotiveNumberException
from myapp.models.product_passports import ProductPassport
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.services import CaseValidationError
from myapp.services.passports.product_passport_service import ProductPassportService
from myapp.services.case_data_service import CaseDataService


class LocoCaseDataService:
    """Подготовка данных локомотивных случаев"""

    @staticmethod
    async def prepare_locomotive(
        session: AsyncSession, data: dict, case: RepairCaseEquipment | None = None
    ) -> None:
        """Проверяет модель, номер и секции локомотива"""
        identity_fields = (
            "locomotive_model_id",
            "locomotive_number",
            "section_mask",
            "passport_id",
        )
        if case is not None and case.locomotive_identity_locked:
            for field in identity_fields:
                if field in data and data[field] != getattr(case, field):
                    raise CaseValidationError(
                        field,
                        "Модель, номер и секции этого архивного случая изменять нельзя",
                    )
            return
        if case is not None and not any(field in data for field in identity_fields):
            return

        passport: ProductPassport | None = None
        if data.get("passport_id") is not None:
            passport = await session.get(ProductPassport, data["passport_id"])
            if passport is None:
                raise CaseValidationError("passport_id", "Выбранный паспорт не найден")
            for field, value in (
                ("locomotive_model_id", passport.locomotive_model_id),
                ("locomotive_number", passport.product_number),
            ):
                if field in data and data[field] is not None and data[field] != value:
                    raise CaseValidationError(
                        field, "Модель или номер не соответствует выбранному паспорту"
                    )
            model_id, number = passport.locomotive_model_id, passport.product_number
        else:
            model_id = data.get(
                "locomotive_model_id", getattr(case, "locomotive_model_id", None)
            )
            number = data.get(
                "locomotive_number", getattr(case, "locomotive_number", None)
            )
            if model_id is None or not isinstance(number, str) or not number.strip():
                raise CaseValidationError(
                    "locomotive_number", "Выберите модель и номер локомотива"
                )
            number = number.strip()

        exception = await session.get(LocomotiveNumberException, (model_id, number))
        if exception is not None:
            if passport is not None:
                raise CaseValidationError(
                    "passport_id", "Этот локомотив используется без привязки к паспорту"
                )
            allowed_mask = exception.section_mask
        else:
            if passport is None:
                passport = await session.scalar(
                    select(ProductPassport).where(
                        ProductPassport.locomotive_model_id == model_id,
                        ProductPassport.product_number == number,
                    )
                )
            if passport is None:
                raise CaseValidationError(
                    "locomotive_number",
                    "Номер недоступен для этой модели: нужен паспорт или разрешённое исключение",
                )
            masks = await ProductPassportService.get_section_masks(
                session, [passport.id]
            )
            allowed_mask = masks.get(passport.id, 0)
            if not allowed_mask:
                raise CaseValidationError(
                    "section_mask", "В паспорте не удалось определить доступные секции"
                )

        mask = data.get("section_mask", getattr(case, "section_mask", None))
        if type(mask) is not int or mask <= 0 or mask & ~allowed_mask:
            raise CaseValidationError(
                "section_mask", "Выбранные секции отсутствуют у этого локомотива"
            )
        data.update(
            locomotive_model_id=model_id,
            locomotive_number=number,
            passport_id=passport.id if passport else None,
        )

    @staticmethod
    def normalize_optional_quantities(data: dict, case=None) -> None:
        """Очищает количество отсутствующего элемента или установленной замены"""
        for quantity, equipment in (
            ("element_quantity", "element_equipment_id"),
            ("new_component_quantity", "new_component_equipment_id"),
            ("new_element_quantity", "new_element_equipment_id"),
        ):
            if case is not None and quantity not in data and equipment not in data:
                continue
            if not data.get(equipment, getattr(case, equipment, None)):
                data[quantity] = None

    @staticmethod
    def prepare_manual_faulty_items(
        data: dict, case: RepairCaseEquipment | None = None
    ) -> None:
        """Проверяет распределение по секциям и обновляет сводные поля оборудования"""
        previous = getattr(case, "manual_faulty_items", None) or []
        provided = "manual_faulty_items" in data and data["manual_faulty_items"] is not None
        if not provided and not previous:
            return
        mask = data.get("section_mask", getattr(case, "section_mask", 0)) or 0
        identity_changed = any(
            field in data and data[field] != getattr(case, field, None)
            for field in ("locomotive_model_id", "locomotive_number", "passport_id")
        )
        rows = data["manual_faulty_items"] if provided else ([] if identity_changed else previous)
        valid = []
        seen = set()
        for row in rows:
            role, section = row["role"], row["section"]
            id_field = f"{role}_equipment_id"
            old_id = getattr(case, id_field, None)
            equipment_id = data.get(id_field, old_id)
            if section not in (1, 2, 4) or not mask & section or not equipment_id:
                if provided:
                    raise CaseValidationError(
                        "manual_faulty_items", "Оборудование должно относиться к выбранной секции"
                    )
                continue
            if not provided and equipment_id != old_id:
                continue
            if (role, section) in seen:
                raise CaseValidationError(
                    "manual_faulty_items", "Данные оборудования в секции указаны дважды"
                )
            seen.add((role, section))
            valid.append({
                "role": role,
                "section": section,
                "quantity": row.get("quantity"),
                "serial_number": row.get("serial_number"),
                "manufacture_date": row.get("manufacture_date"),
            })

        if not provided and valid == previous:
            data.pop("manual_faulty_items", None)
            return
        data["manual_faulty_items"] = valid
        CaseDataService.summarize_manual_faulty_items(data, valid, previous)

    @staticmethod
    def normalize_installed_serials(
        data: dict, case: RepairCaseEquipment | None = None
    ) -> None:
        """Подставляет б/н вместо пустого номера выбранного установленного оборудования"""
        for role in ("component", "element"):
            field = role + "_serial_number_new"
            id_field = "new_" + role + "_equipment_id"
            equipment_id = data.get(id_field, getattr(case, id_field, None))
            if equipment_id and (field in data or id_field in data):
                value = data.get(field, getattr(case, field, None))
                data[field] = (value or "").strip() or "б/н"

    @staticmethod
    async def get_locomotive_numbers(
        session, locomotive_model_id: int, search: str = "", limit: int = 50
    ) -> list[dict]:
        """Поиск только внутри выбранной модели; исключения берём из БД"""
        exceptions = (
            await session.scalars(
                select(LocomotiveNumberException).where(
                    LocomotiveNumberException.locomotive_model_id == locomotive_model_id
                )
            )
        ).all()
        variants = {
            item.locomotive_number: dict(
                locomotive_number=item.locomotive_number,
                passport_id=None,
                section_mask=item.section_mask,
            )
            for item in exceptions
        }
        escaped = (
            search.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        )
        passports = (
            await session.scalars(
                select(ProductPassport)
                .where(
                    ProductPassport.locomotive_model_id == locomotive_model_id,
                    ProductPassport.product_number.ilike(f"%{escaped}%", escape="\\"),
                )
                .order_by(ProductPassport.product_number)
                .limit(limit + len(exceptions))
            )
        ).all()
        masks = await ProductPassportService.get_section_masks(
            session, [p.id for p in passports]
        )
        for passport in passports:
            if passport.product_number not in variants and masks.get(passport.id):
                variants[passport.product_number] = dict(
                    locomotive_number=passport.product_number,
                    passport_id=passport.id,
                    section_mask=masks[passport.id],
                )
        return [
            variants[number]
            for number in sorted(variants)
            if search.strip().casefold() in number.casefold()
        ][:limit]
