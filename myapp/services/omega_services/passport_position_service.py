import re
from collections import defaultdict
from typing import Any, NoReturn
from sqlalchemy import or_, select

from myapp.loco.models.equipment import Equipment
from myapp.train.services.equipment_service import equipment_details
from myapp.utils.equipment_hierarchy import passport_classifier_ids
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.models.product_passports import (
    CasePassportLink,
    ProductPassportEvent,
    ProductPassportEventItem,
    ProductPassportNode,
)
from myapp.schemas.omega.product_passports import PassportPositionContext
from myapp.services import CaseValidationError
from myapp.services.omega_services.product_passport_service import (
    ProductPassportService,
)


class PassportPositionService:
    """Выбор позиций паспорта и состава замены"""

    INSTANCE_FIELDS = (
        "equipment_id",
        "equipment_name",
        "serial_number",
        "manufacture_date_text",
        "manufacture_date",
        "supplier_id",
        "manufacturer",
        "install_date",
        "designation",
        "full_name",
        "tree_name",
    )

    TYPE_FIELDS = (
        "equipment_id",
        "equipment_name",
        "supplier_id",
        "tree_name",
        "designation",
        "full_name",
    )

    @classmethod
    def is_type_only_change(cls, fields, before=None, after=None):
        """Отличает уточнение типа от изменения реквизитов экземпляра"""
        other_fields = set(fields).difference(cls.TYPE_FIELDS)
        if "equipment_id" not in fields:
            return False
        if not other_fields:
            return True
        return (
            before is not None
            and after is not None
            and other_fields <= {"manufacture_date", "manufacture_date_text"}
            and bool(before.get("manufacture_date"))
            and before["manufacture_date"] == after.get("manufacture_date")
        )

    @classmethod
    def with_corrected_type(cls, state, source):
        """Переносит уточнённый тип, сохраняя остальные реквизиты экземпляра"""
        return {
            **state,
            **{field: source.get(field) for field in cls.TYPE_FIELDS},
            "_type_corrected": True,
        }

    @staticmethod
    def same_instance(before, after):
        """Сверяет установку и реквизиты экземпляра на одной позиции"""
        return all(
            before.get(field) == after.get(field)
            for field in (
                "_installation_case_id",
                "serial_number",
                "manufacture_date_text",
                "manufacture_date",
                "install_date",
            )
        )

    @staticmethod
    def fail(message: str, field: str = "passport_links") -> NoReturn:
        """Сообщает об ошибке выбора или изменения паспорта"""
        raise CaseValidationError(field, message)

    @staticmethod
    def clean(value):
        """Убирает пробелы и заменяет пустую строку на None"""
        return value.strip() or None if isinstance(value, str) else value

    @staticmethod
    def snapshot(node, equipment):
        """Сохраняет данные оборудования на выбранной позиции"""
        return dict(
            schema_version=1,
            is_present=node.is_present,
            equipment_id=getattr(node, "train_equipment_id", None) or node.equipment_id,
            equipment_name=equipment.get(
                getattr(node, "train_equipment_id", None) or node.equipment_id, {}
            ).get("name"),
            serial_number=node.serial_number,
            manufacture_date_text=node.manufacture_date_text
            or (
                node.manufacture_date.strftime("%d.%m.%Y")
                if node.manufacture_date
                else None
            ),
            manufacture_date=(
                node.manufacture_date.isoformat() if node.manufacture_date else None
            ),
            supplier_id=(
                equipment.get(node.train_equipment_id, {}).get("supplier_id")
                if getattr(node, "train_equipment_id", None) is not None
                else node.supplier_id
            ),
            manufacturer=(
                equipment.get(node.train_equipment_id, {}).get("manufacturer")
                if getattr(node, "train_equipment_id", None) is not None
                else node.manufacturer
            ),
            install_date=node.install_date.isoformat() if node.install_date else None,
            designation=node.designation,
            full_name=node.full_name,
            tree_name=node.tree_name,
        )

    @staticmethod
    def compose(baseline, changes):
        """Применяет изменения к исходным данным позиции"""
        state = dict(baseline)
        for item in changes:
            for field in item.changed_fields:
                state[field] = item.after_state.get(field)
        return state

    @staticmethod
    async def equipment(session, direction="loco"):
        """Читает типы оборудования и их поставщиков"""
        if direction == "train":
            return await equipment_details(session)
        model = Equipment
        rows = (
            await session.execute(
                select(
                    model.id,
                    model.equipment_name,
                    model.parent_id,
                    model.supplier_id,
                )
            )
        ).all()
        result = {
            r.id: {
                "name": r.equipment_name,
                "parent_id": r.parent_id,
                "supplier_id": r.supplier_id,
            }
            for r in rows
        }

        return result

    @staticmethod
    def family(eid, equipment):
        """Возвращает родителя типа оборудования в классификаторе"""
        row = equipment.get(eid)
        return row.get("parent_id") if row else None

    @classmethod
    def allowed_types(cls, eid, equipment):
        """Возвращает допустимые типы для замены оборудования"""
        row = equipment.get(eid)
        if not row:
            return []
        family = cls.family(eid, equipment)
        return [
            {"id": key, "name": value["name"].replace("_", " ")}
            for key, value in equipment.items()
            if key == eid or (family is not None and value["parent_id"] == family)
        ]

    @classmethod
    async def load(cls, session, passport_id, as_of=None, exclude_case_id=None):
        """Читает состав на дату с исправленными реквизитами того же экземпляра"""
        passport = await ProductPassportService.get_by_id(session, passport_id)
        if passport is None:
            cls.fail("Паспорт не найден")
        equipment = getattr(passport, "catalogue_details", None) or await cls.equipment(
            session, "train" if passport.train_model_id is not None else "loco"
        )
        nodes = {n.id: n for n in passport.nodes}
        changes = defaultdict(list)
        installations = {}
        later_corrections = defaultdict(list)
        replaced = set()
        stmt = (
            select(
                ProductPassportEventItem,
                ProductPassportEvent.kind,
                ProductPassportEvent.source_case_id,
                ProductPassportEvent.effective_date,
                ProductPassportEvent.case_id,
            )
            .join(ProductPassportEvent)
            .where(
                ProductPassportEvent.passport_id == passport_id,
                ProductPassportEvent.status == "active",
            )
            .order_by(
                ProductPassportEvent.effective_date,
                ProductPassportEvent.day_order,
                ProductPassportEvent.id,
            )
        )
        if as_of:
            corrected_nodes = (
                select(ProductPassportEventItem.node_id)
                .join(ProductPassportEvent)
                .where(
                    ProductPassportEvent.passport_id == passport_id,
                    ProductPassportEvent.status == "active",
                    ProductPassportEvent.kind == "manual_correction",
                    ProductPassportEvent.effective_date > as_of,
                )
                .correlate(None)
            )
            stmt = stmt.where(
                or_(
                    ProductPassportEvent.effective_date <= as_of,
                    ProductPassportEventItem.node_id.in_(corrected_nodes),
                )
            )
        for item, kind, source_case_id, effective_date, event_case_id in (
            await session.execute(stmt)
        ).all():
            if not item.changed_fields:
                continue
            node_id = item.node_id
            manual_correction = kind == "manual_correction"
            if exclude_case_id is not None and event_case_id == exclude_case_id:
                if kind == "case_replacement":
                    replaced.add(node_id)
                continue
            if as_of and effective_date > as_of:
                if manual_correction:
                    if node_id not in replaced:
                        later_corrections[node_id].append(item)
                else:
                    # Фактическая замена завершает историю экземпляра
                    replaced.add(node_id)
                continue
            if manual_correction and node_id in replaced:
                continue
            if kind in ("case_replacement", "historical_replacement"):
                replaced.discard(node_id)
            changes[node_id].append(item)
            if kind == "case_replacement":
                installations[node_id] = source_case_id
        states = {
            n.id: cls.compose(
                n.baseline_state or cls.snapshot(n, equipment), changes[n.id]
            )
            for n in passport.nodes
        }
        for node_id, case_id in installations.items():
            states[node_id]["_installation_case_id"] = case_id
        for node_id, corrections in later_corrections.items():
            state = states[node_id]
            for item in corrections:
                before = item.before_state
                if state.get("equipment_id") != before.get(
                    "equipment_id"
                ) or not cls.same_instance(state, before):
                    break
                state = cls.compose(state, [item])
                if "equipment_id" in item.changed_fields:
                    state["_type_corrected"] = True
                scan_key = "passport_files_instance_key"
                if before.get(scan_key) != item.after_state.get(scan_key):
                    state[scan_key] = item.after_state.get(scan_key)
            states[node_id] = state
        if exclude_case_id and as_of:
            await cls._apply_case_corrections(
                session, passport_id, as_of, exclude_case_id, states
            )
        by_code = {n.omega_code: n for n in passport.nodes}
        return passport, nodes, states, equipment, by_code

    @classmethod
    async def _apply_case_corrections(
        cls, session, passport_id, fault_date, case_id, states
    ):
        """Учитывает исправления снятого экземпляра при открытии исходного случая"""
        links = await session.scalars(
            select(CasePassportLink)
            .join(
                RepairCaseEquipment, RepairCaseEquipment.id == CasePassportLink.case_id
            )
            .where(
                CasePassportLink.case_id == case_id,
                RepairCaseEquipment.passport_id == passport_id,
                RepairCaseEquipment.fault_date == fault_date,
                or_(
                    CasePassportLink.selected_state["_type_corrected"].as_boolean().is_(True),
                    CasePassportLink.selected_state.has_key("_removed_file_identity"),
                ),
            )
        )
        for link in links:
            state = states.get(link.node_id)
            removed = link.selected_state.get("_removed_file_identity")
            if state and removed:
                state = {
                    **state,
                    **{field: link.selected_state.get(field) for field in (
                        "serial_number", "manufacture_date", "manufacture_date_text",
                    )},
                    "_removed_file_identity": removed,
                }
                states[link.node_id] = state
            if (
                state
                and not state.get("_type_corrected")
                and cls.same_instance(state, link.selected_state)
            ):
                states[link.node_id] = cls.with_corrected_type(
                    state, link.selected_state
                )

    @staticmethod
    def ancestors(node, by_code):
        """Перебирает позицию и её родителей до корня паспорта"""
        seen = set()
        while node and node.id not in seen:
            seen.add(node.id)
            yield node
            node = by_code.get(node.parent_omega_code)

    @classmethod
    def context(
        cls, node: ProductPassportNode, by_code: dict[int, ProductPassportNode]
    ) -> PassportPositionContext:
        """Определяет секцию, тележку, КП и сторону позиции"""
        chain = list(cls.ancestors(node, by_code))
        section = next(
            (
                ProductPassportService.section_bit(n.tree_name, n.full_name)
                for n in chain
                if ProductPassportService.section_bit(n.tree_name, n.full_name)
            ),
            0,
        )
        bogie = next(
            (n for n in chain if re.match(r"^тележка\s*\d", n.tree_name, re.I)), None
        )
        kp = None
        for n in chain:
            name = n.tree_name or ""
            # КП01 в названии предохранительного клапана не является номером колёсной пары
            match = re.search(
                r"(?<!\w)КП\s*([1-4])(?!\d)|(?<!\d)([1-4])\s*КП\b|кол[её]сная\s+пара\s*([1-4])(?!\d)",
                name,
                re.I,
            )
            if match:
                kp = int(next(v for v in match.groups() if v))
                break
        name = node.tree_name or ""
        side = (
            "левый"
            if re.search(r"\bлев", name, re.I)
            else "правый" if re.search(r"\bправ", name, re.I) else None
        )
        contactor = re.match(r"^\s*([КK]\d+[А-ЯA-Z]?)\b", name, re.I)
        position = contactor[1] if contactor and "контактор" in name.lower() else None
        caption = (
            ", ".join(x for x in [side, f"КП{kp}" if kp else None] if x)
            or position
            or "Позиция"
        )
        return {
            "section": section,
            "section_name": {1: "А", 2: "Б", 4: "Бустер"}.get(section, "Общее"),
            "bogie_id": bogie.id if bogie else None,
            "kp": kp,
            "side": side,
            "position": position,
            "caption": caption,
            "path": " / ".join(n.tree_name for n in reversed(chain)),
        }

    @classmethod
    def label(cls, node, state: dict[str, Any], by_code) -> str:
        """Составляет подпись позиции с заводским номером"""
        context = cls.context(node, by_code)
        prefix = context["caption"]
        if prefix == "Позиция":
            prefix = ""
        return (
            (prefix + " " if prefix else "")
            + "№ "
            + (state.get("serial_number") or "—")
        )

    @classmethod
    def element_component_ids(
        cls, node, nodes, states: dict[int, dict[str, Any]], by_code,
        parent_ids, equipment: dict[int, dict[str, Any]],
    ) -> set[int]:
        """Находит выбранные компоненты по дереву или принадлежности к той же КП"""
        parents = set(parent_ids or ())
        if not parents:
            return set()
        direct = parents.intersection(
            ancestor.id
            for ancestor in cls.ancestors(node, by_code)
            if ancestor.id != node.id
        )
        if not equipment:
            return direct

        # Omega хранит часть элементов КП в соседних ветках тележки
        element_ctx = cls.context(node, by_code)
        keys = ("section", "bogie_id", "kp")
        if not all(element_ctx[key] for key in keys):
            return direct

        classifier_parents = set()
        equipment_id = states[node.id].get("equipment_id")
        while equipment_id is not None and equipment_id in equipment and equipment_id not in classifier_parents:
            classifier_parents.add(equipment_id)
            equipment_id = cls.family(equipment_id, equipment)
        classifier_parents.discard(states[node.id].get("equipment_id"))

        related = set()
        for parent_id in parents - direct:
            parent = nodes.get(parent_id)
            if (
                parent is None
                or not re.search(r"кол[её]сная\s+пара", parent.tree_name or "", re.I)
                or not states[parent_id].get("is_present", True)
                or states[parent_id].get("equipment_id") not in classifier_parents
            ):
                continue
            parent_ctx = cls.context(parent, by_code)
            if all(parent_ctx[key] == element_ctx[key] for key in keys):
                related.add(parent_id)
        return direct or (related if len(related) == 1 else set())

    @classmethod
    def candidates(
        cls,
        nodes,
        states,
        by_code,
        equipment_id,
        parent_nodes=None,
        *,
        equipment=None,
        section_mask=None,
    ):
        """Находит экземпляры нужного типа в выбранных секциях и под выбранным компонентом"""
        return [
            n
            for n in nodes.values()
            if equipment_id
            and states[n.id].get("equipment_id") == equipment_id
            and states[n.id].get("is_present", True)
            and (
                section_mask is None
                or not (section := cls.context(n, by_code)["section"])
                or section & section_mask
            )
            and (
                not parent_nodes
                or cls.element_component_ids(
                    n, nodes, states, by_code, parent_nodes, equipment
                )
            )
        ]

    @classmethod
    async def classifier_ids(
        cls, session, nodes, states, equipment, by_code, section_mask
    ):
        """Оставляет паспортные обозначения выбранных секций и оборудование для ручного ввода"""
        known_ids = (
            await session.scalars(
                select(ProductPassportNode.equipment_id)
                .where(ProductPassportNode.equipment_id.is_not(None))
                .distinct()
            )
        ).all()
        present_ids = set()
        for node in nodes.values():
            state = states[node.id]
            section = cls.context(node, by_code)["section"]
            if state.get("is_present", True) and (
                not section or section & section_mask
            ):
                present_ids.add(state.get("equipment_id"))
        return passport_classifier_ids(
            equipment, known_ids, present_ids, managed_level=4
        )

    @classmethod
    async def options(
        cls,
        session,
        passport_id,
        component_id,
        element_id,
        section_mask,
        as_of,
        case_id=None,
        component_nodes=None,
    ):
        """Возвращает доступные экземпляры для выбора в случае"""
        _, nodes, states, equipment, by_code = await cls.load(
            session, passport_id, as_of, case_id
        )
        result = {
            "component": [],
            "element": [],
            "required_roles": [],
            "allowed_equipment_ids": await cls.classifier_ids(
                session, nodes, states, equipment, by_code, section_mask
            ),
        }
        for role, eid in [("component", component_id), ("element", element_id)]:
            if not eid:
                continue
            matches = cls.candidates(
                nodes,
                states,
                by_code,
                eid,
                component_nodes if role == "element" else None,
                equipment=equipment,
                section_mask=section_mask,
            )
            if matches:
                result["required_roles"].append(role)
            for n in matches:
                ctx = cls.context(n, by_code)
                result[role].append(
                    {
                        "id": n.id,
                        "name": cls.label(n, states[n.id], by_code),
                        "version": n.version,
                        "state": states[n.id],
                        "context": ctx,
                        "component_node_ids": (
                            sorted(
                                cls.element_component_ids(
                                    n,
                                    nodes,
                                    states,
                                    by_code,
                                    component_nodes,
                                    equipment,
                                )
                            )
                            if role == "element"
                            else []
                        ),
                    }
                )
            result[role].sort(
                key=lambda x: (x["context"]["section"], x["context"]["path"], x["id"])
            )
        return result

    @classmethod
    def descendants(cls, root, nodes, by_code):
        """Возвращает позицию вместе с её детьми"""
        return [
            n
            for n in nodes.values()
            if any(a.id == root.id for a in cls.ancestors(n, by_code))
        ]

    @classmethod
    def validate_links(
        cls,
        nodes,
        states,
        by_code,
        links,
        component_id,
        element_id,
        section_mask: int | None,
        *,
        equipment=None,
    ):
        """Проверяет тип, секцию и родителя выбранных экземпляров"""
        parent_nodes = {x["node_id"] for x in links if x["role"] == "component"}
        seen = set()
        for link in links:
            nid, role = link["node_id"], link["role"]
            if (
                nid not in nodes
                or role not in ("component", "element")
                or (nid, role) in seen
            ):
                cls.fail("Недопустимая или повторная позиция паспорта")
            seen.add((nid, role))
            n = nodes[nid]
            state = states[nid]
            expected = component_id if role == "component" else element_id
            if (
                state.get("equipment_id") != expected
                or not expected
                or not state.get("is_present", True)
            ):
                cls.fail(
                    "Тип выбранной позиции не соответствует неисправному оборудованию"
                )
            ctx = cls.context(n, by_code)
            if ctx["section"] and not (section_mask or 0) & ctx["section"]:
                cls.fail("Выбрана позиция другой секции")
            parent_id = link.get("parent_node_id")
            if role == "element" and parent_nodes and parent_id is None:
                cls.fail("Для элемента должен быть выбран соответствующий компонент")
            if parent_id is not None:
                if parent_id not in parent_nodes:
                    cls.fail("Не выбран родительский компонент элемента")
                if parent_id not in cls.element_component_ids(
                    n, nodes, states, by_code, parent_nodes, equipment
                ):
                    cls.fail("Элемент не принадлежит выбранному компоненту")
        # Если у выбранного компонента нет такого ребёнка в паспорте, оставляем ручной ввод
        for role, eid in [("component", component_id), ("element", element_id)]:
            matches = cls.candidates(
                nodes,
                states,
                by_code,
                eid,
                parent_nodes if role == "element" else None,
                equipment=equipment,
                section_mask=section_mask,
            )
            if matches and not any(x["role"] == role for x in links):
                cls.fail("Выберите паспортные экземпляры: " + role)

    @staticmethod
    def equipment_tree_name(old, equipment_name, context):
        """Сохраняет полное название контактора и его схемную позицию"""
        previous = old.get("tree_name") or ""
        name = (equipment_name or "").replace("_", " ").strip()
        position = context.get("position")
        match = re.match(r"^\s*([КK]\d+[А-ЯA-Z]?)\b", previous, re.I)
        if not position and match:
            position = match[1]
        contactor = re.search(r"контактор", previous + " " + name, re.I) or (
            position and re.match(r"^(?:АМ|AM|СТ|CT)[\s-]*\d", name, re.I)
        )
        if contactor:
            name = re.sub(
                r"^\s*(?:[КK]\d+[А-ЯA-Z]?\s+)?Контактор\s+(?:электромагнитный\s+)?",
                "",
                name,
                flags=re.I,
            )
            am = re.fullmatch(
                r"(?:АМ|AM)[\s-]*(\d+)[.,](\d+)[\s-]+(\d+)[\s-]+(\d+)", name, re.I
            )
            if am:
                name = f"АМ-{am[1]},{am[2].rstrip('0') or '0'}-{am[3]}-{am[4]}"
            return " ".join(
                part for part in (position, "Контактор электромагнитный", name) if part
            )
        if equipment_name == old.get("equipment_name"):
            return previous
        updated = (
            re.sub(
                re.escape((old.get("equipment_name") or "").replace("_", " ")),
                name,
                previous,
                flags=re.I,
            )
            if old.get("equipment_name")
            else previous
        )
        if updated != previous:
            return updated
        caption = context.get("caption")
        return ((caption + " ") if caption and caption != "Позиция" else "") + name
