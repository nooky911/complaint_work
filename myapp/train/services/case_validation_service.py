from fastapi import HTTPException
from sqlalchemy import select

from myapp.models.auxiliaries import FaultDiscoveryPlace
from myapp.models.product_passports import ProductPassport
from myapp.services.passports.passport_position_service import PassportPositionService
from myapp.services.reference_service import ReferenceService
from myapp.services.warranty_service import WarrantyService
from myapp.train.models.equipment import TrainEquipment, TrainEquipmentMalfunction
from myapp.train.services.passport_selection_service import passport_selection, wagon_nodes
from myapp.utils.equipment_hierarchy import inherited_equipment_value
from myapp.validators.case_write import validate_case_write


class TrainCaseValidationService:
    """Проверка данных случая, выбранных вагонов и оборудования электропоезда"""

    @staticmethod
    async def validate(session, data, existing=None):
        """Проверяет паспорт, принадлежность вагонов, иерархию и неисправность"""
        await TrainCaseValidationService._validate_train_fields(session, data)
        passport = await session.get(ProductPassport, data.passport_id)
        if not passport or passport.train_model_id != data.train.train_model_id:
            raise HTTPException(422, "Паспорт не соответствует модели поезда")
        _, node_map, states, _, owners, available_ids = await passport_selection(
            session,
            data.passport_id,
            data.train.wagon_node_ids,
            data.fault_date,
            existing[0].id if existing else None,
        )
        wagons, by_id, by_code = TrainCaseValidationService._validate_wagon_selection(
            data, node_map
        )
        equipment = {
            e.id: e for e in (await session.scalars(select(TrainEquipment))).all()
        }
        old = TrainCaseValidationService._validate_equipment_path(data, equipment)
        leaf = old[-1]
        legacy = bool(
            existing
            and existing[0].passport_id == data.passport_id
            and existing[0].fault_date == data.fault_date
            and set(existing[1].wagon_node_ids) == set(data.train.wagon_node_ids)
            and set(existing[1].passport_node_ids) == set(data.train.passport_node_ids)
            and all(
                getattr(existing[1], field) == getattr(data.train, field)
                for field in ("equipment_id", "component_id", "element_id")
            )
        )
        if leaf.id not in available_ids and not legacy:
            raise HTTPException(422, "Оборудование отсутствует в выбранных вагонах")
        TrainCaseValidationService._validate_faulty_selection(
            data, legacy, owners, states, wagons, by_id, by_code
        )
        linked = await session.scalar(
            select(TrainEquipmentMalfunction.equipment_id).where(
                TrainEquipmentMalfunction.equipment_id == leaf.id,
                TrainEquipmentMalfunction.malfunction_id == data.malfunction_id,
            )
        )
        if not linked:
            raise HTTPException(
                422, "Неисправность не привязана к выбранному оборудованию"
            )
        installed = TrainCaseValidationService._validate_replacement(data, old, equipment)
        return (
            passport,
            inherited_equipment_value(leaf.id, equipment, "supplier_id"),
            inherited_equipment_value(
                installed.id if installed else None, equipment, "supplier_id"
            ),
        )

    @staticmethod
    async def _validate_train_fields(session, data):
        validate_case_write(data)
        if data.repair_type_id == 8:
            raise HTTPException(422, "Тип ремонта Другое недоступен для поездов")
        await WarrantyService.validate_train_summaries(session, data.warranty_work)
        for field in (
            "locomotive_model_id",
            "locomotive_number",
            "section_mask",
            "component_equipment_id",
            "element_equipment_id",
            "new_component_equipment_id",
            "new_element_equipment_id",
        ):
            if getattr(data, field) is not None:
                raise HTTPException(
                    422, "Поездная форма не принимает локомотивные поля"
                )
        if any(
            getattr(data.warranty_work, field)
            for field in WarrantyService.TRAIN_UNSUPPORTED_FIELDS
        ):
            raise HTTPException(
                422,
                "Повторное уведомление и акт исследования для поездов не используются",
            )
        discovery = await session.get(FaultDiscoveryPlace, data.fault_discovered_at_id)
        if not discovery or not ReferenceService.discovery_allowed(
            discovery.name, "train"
        ):
            raise HTTPException(
                422, "Выберите поездной вариант выявления неисправности"
            )

    @staticmethod
    def _validate_wagon_selection(data, node_map):
        nodes = list(node_map.values())
        wagons = {n.id: n for n in wagon_nodes(nodes)}
        if not set(data.train.wagon_node_ids) <= wagons.keys():
            raise HTTPException(422, "Выбранный вагон отсутствует в паспорте")
        by_id = {n.id: n for n in nodes}
        by_code = {n.omega_code: n for n in nodes}
        for node_id in data.train.passport_node_ids:
            node = by_id.get(node_id)
            seen = set()
            while node and node.id not in wagons and node.id not in seen:
                seen.add(node.id)
                node = by_code.get(node.parent_omega_code)
            if not node or node.id not in data.train.wagon_node_ids:
                raise HTTPException(
                    422, "Оборудование паспорта не принадлежит выбранным вагонам"
                )
        return wagons, by_id, by_code

    @staticmethod
    def _validate_equipment_path(data, equipment):
        old = []
        for level, field in enumerate(
            ("equipment_id", "component_id", "element_id"), 2
        ):
            value = getattr(data.train, field)
            if value is None:
                if level == 3 and data.train.element_id:
                    raise HTTPException(422, "Выберите компонент перед элементом")
                continue
            item = equipment.get(value)
            if (
                not item
                or item.level != level
                or (old and item.parent_id != old[-1].id)
            ):
                raise HTTPException(422, "Нарушена иерархия поездного оборудования")
            old.append(item)
        return old

    @staticmethod
    def _validate_faulty_selection(
        data, legacy, owners, states, wagons, by_id, by_code
    ):
        selected_ids = set(data.train.passport_node_ids)
        component_nodes = {
            node_id
            for node_id in owners
            if states[node_id].get("is_present", True)
            and states[node_id].get("equipment_id")
            == (data.train.component_id or data.train.equipment_id)
        }
        element_nodes = {
            node_id
            for node_id in owners
            if states[node_id].get("is_present", True)
            and data.train.element_id
            and states[node_id].get("equipment_id") == data.train.element_id
        }
        if selected_ids - component_nodes - element_nodes:
            raise HTTPException(
                422,
                "Экземпляр паспорта не соответствует выбранному компоненту или элементу",
            )
        manual_keys = set()
        for item in data.manual_faulty_items or []:
            if item.section not in wagons or item.section not in data.train.wagon_node_ids:
                raise HTTPException(422, "Ручные данные должны относиться к выбранному вагону")
            if (
                (item.role == "component" and component_nodes)
                or (item.role == "element" and (element_nodes or not data.train.element_id))
            ):
                raise HTTPException(422, "Проверьте способ выбора оборудования вагона")
            key = (item.section, item.role)
            if key in manual_keys:
                raise HTTPException(422, "Ручные данные оборудования вагона указаны дважды")
            manual_keys.add(key)
        selected_components = selected_ids & component_nodes
        selected_elements = selected_ids & element_nodes
        if not legacy and (
            (component_nodes and not selected_components)
            or (element_nodes and not selected_elements)
        ):
            raise HTTPException(
                422,
                "Выберите неисправные экземпляры согласно паспорту: сначала компонент, затем его элементы",
            )
        if (
            component_nodes
            and selected_elements
            and (selected_components or not legacy)
        ):
            for node_id in selected_elements:
                ancestors = PassportPositionService.ancestors(by_id[node_id], by_code)
                if not any(parent.id in selected_components for parent in ancestors):
                    raise HTTPException(
                        422, "Элемент паспорта не принадлежит выбранному компоненту"
                    )

    @staticmethod
    def _validate_replacement(data, old, equipment):
        # В существующем справочнике 1 — оборудование, 2 — компонент, 3 — элемент
        target = {1: 2, 2: 3, 3: 4}.get(data.repair_type_id)
        replacements = [
            getattr(data.train, f)
            for f in ("new_equipment_id", "new_component_id", "new_element_id")
        ]
        if target:
            replacement = equipment.get(replacements[target - 2])
            source = next((e for e in old if e.level == target), None)
            if (
                not source
                or not replacement
                or replacement.level != target
                or replacement.parent_id != source.parent_id
            ):
                raise HTTPException(
                    422, "Выберите установленную замену на соответствующем уровне"
                )
        elif any(replacements):
            raise HTTPException(422, "Выбранный тип ремонта не предполагает замену")
        if any(v is not None and i + 2 != target for i, v in enumerate(replacements)):
            raise HTTPException(422, "Замена указана на неверном уровне")

        installed = next(
            (equipment[v] for v in reversed(replacements) if v in equipment), None
        )
        return installed
