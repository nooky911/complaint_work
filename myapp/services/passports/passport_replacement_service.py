import re
from collections import defaultdict
from datetime import datetime
from typing import Any

from myapp.services.passports.passport_position_service import (
    PassportPositionService,
)


class PassportReplacementService:
    """Рассчитывает состав замены и формирует данные установленных экземпляров"""

    REPLACEMENT_TYPES = {1, 2, 3}

    @classmethod
    def is_kmb_failure(cls, eid, equipment):
        """Проверяет, относится ли неисправное оборудование к смене КМБ"""
        names, seen = [], set()
        while eid in equipment and eid not in seen:
            seen.add(eid)
            row = equipment[eid]
            names.append(
                row["name"].lower().replace("_", " ").replace("ё", "е").strip()
            )
            eid = row["parent_id"]
        return any(
            n in {"тэд", "кп", "кмб"}
            or "колесная пара" in n
            or "подшипник" in n
            or "тяговый двигатель" in n
            for n in names
        )

    @classmethod
    def is_kmb_position(cls, node, state, equipment, by_code):
        """Учитывает и классификатор, и принадлежность позиции к КП в паспорте"""
        ctx = PassportPositionService.context(node, by_code)
        if not (ctx["section"] and ctx["bogie_id"] and ctx["kp"]):
            # Не превращаем явно выбранную КП в обычную замену при сломанном контексте
            return any(
                re.search(
                    r"кол[её]сная\s+пара|тяговый (?:электро)?двигатель",
                    a.tree_name or "",
                    re.I,
                )
                for a in PassportPositionService.ancestors(node, by_code)
            )
        return cls.is_kmb_failure(state.get("equipment_id"), equipment) or any(
            re.search(r"кол[её]сная\s+пара|подшипник", a.tree_name or "", re.I)
            for a in PassportPositionService.ancestors(node, by_code)
        )

    @staticmethod
    def kmb_member(name):
        """Проверяет, входит ли позиция в заменяемый состав КМБ"""
        name = name.lower().replace("_", " ")
        return any(
            re.search(pattern, name)
            for pattern in (
                r"кол[её]сная пара",
                r"подшипник",
                r"поводок тэд",
                r"тяговый (?:электро)?двигатель",
                r"(?:электро)?двигатель тяговый",
                r"корпус букс",
                r"кожух редуктора",
            )
        )

    @classmethod
    def plan(cls, nodes, states, equipment, by_code, links, repair_type: int):
        """Составляет список позиций для заполнения установленного оборудования"""
        roots = {}
        if repair_type not in cls.REPLACEMENT_TYPES:
            return []
        chosen = [
            nodes[x["node_id"]]
            for x in links
            if x["role"] == ("element" if repair_type == 3 else "component")
        ]
        if repair_type == 1:
            roots = cls._kmb_roots(nodes, states, equipment, by_code, links)
            if roots:
                chosen = []
        for root in chosen:
            roots[root.id] = (
                "element" if repair_type == 3 else "component",
                str(root.id),
                False,
            )
        planned = cls._build_replacement_rows(nodes, states, equipment, by_code, roots)
        return cls._order_plan(nodes, by_code, planned)

    @classmethod
    def _kmb_roots(cls, nodes, states, equipment, by_code, links):
        """Определяет состав КМБ и обязательные заводские номера"""
        roots = {}
        failed = [nodes[x["node_id"]] for x in links]
        kmb = [
            n
            for n in failed
            if cls.is_kmb_position(n, states[n.id], equipment, by_code)
        ]
        if kmb:
            for failed_node in kmb:
                ctx = PassportPositionService.context(failed_node, by_code)
                if not all([ctx["section"], ctx["bogie_id"], ctx["kp"]]):
                    PassportPositionService.fail(
                        "Не удалось однозначно определить секцию, тележку и КП для смены КМБ. Уточните позицию в паспорте."
                    )
                key = f"{ctx['section']}:{ctx['bogie_id']}:{ctx['kp']}"
                members = [
                    n
                    for n in nodes.values()
                    if cls.kmb_member(n.tree_name)
                    and all(
                        PassportPositionService.context(n, by_code)[k] == ctx[k]
                        for k in ("section", "bogie_id", "kp")
                    )
                ]
                # Включаем само оборудование, пропуская пустые промежуточные узлы
                members = [
                    n
                    for n in members
                    if states[n.id].get("serial_number")
                    or states[n.id].get("equipment_id")
                    or not any(
                        v.parent_omega_code == n.omega_code for v in nodes.values()
                    )
                ]
                kp_roots = [
                    n
                    for n in members
                    if re.search(r"кол[её]сная пара", n.tree_name, re.I)
                ]
                ted_roots = [
                    n
                    for n in members
                    if re.search(
                        r"тяговый (?:электро)?двигатель|(?:электро)?двигатель тяговый",
                        n.tree_name,
                        re.I,
                    )
                ]
                if len(kp_roots) != 1 or len(ted_roots) != 1:
                    PassportPositionService.fail(
                        "В составе КМБ должны однозначно определяться одна КП и один ТЭД. Исправьте состав паспорта."
                    )
                for root in members:
                    roots[root.id] = (
                        "kmb",
                        key,
                        root.id in {kp_roots[0].id, ted_roots[0].id},
                    )
        return roots

    @staticmethod
    def _build_replacement_rows(nodes, states, equipment, by_code, roots):
        """Формирует строки замены для выбранных корней и их детей"""
        planned = {}
        for rid, (scope, key, mandatory) in roots.items():
            root = nodes[rid]
            for n in PassportPositionService.descendants(root, nodes, by_code):
                state = states[n.id]
                if not state.get("is_present", True):
                    continue
                if n.id != rid and not (
                    state.get("serial_number") or state.get("equipment_id")
                ):
                    continue
                if n.id in planned:
                    planned[n.id]["required_serial"] |= mandatory and n.id == rid
                    continue
                ctx = PassportPositionService.context(n, by_code)
                planned[n.id] = {
                    "node_id": n.id,
                    "version": n.version,
                    "scope": scope,
                    "group_key": key,
                    "parent_node_id": (
                        by_code[n.parent_omega_code].id
                        if n.parent_omega_code in by_code
                        else None
                    ),
                    "context": ctx,
                    "label": n.tree_name,
                    "position": ctx["caption"],
                    "before_state": state,
                    "equipment_id": state.get("equipment_id"),
                    "serial_number": None,
                    "manufacture_date_text": None,
                    "required_serial": mandatory and n.id == rid,
                    "allowed_types": (
                        []
                        if scope == "kmb"
                        else PassportPositionService.allowed_types(
                            state.get("equipment_id"), equipment
                        )
                    ),
                }
        return planned

    @staticmethod
    def _order_plan(nodes, by_code, planned):
        """Упорядочивает строки замены по дереву и положению оборудования"""
        children = defaultdict(list)
        for planned_item in planned.values():
            planned_item["parent_node_id"] = next(
                (
                    a.id
                    for a in PassportPositionService.ancestors(
                        nodes[planned_item["node_id"]], by_code
                    )
                    if a.id != planned_item["node_id"] and a.id in planned
                ),
                None,
            )
            children[planned_item["parent_node_id"]].append(planned_item)

        def order(row):
            """Определяет порядок позиций внутри состава замены"""
            label = row["label"].lower()
            priority = (
                0
                if re.search(r"кол[её]сная пара", label)
                else (
                    1
                    if re.search(
                        r"тяговый (?:электро)?двигатель|(?:электро)?двигатель тяговый",
                        label,
                    )
                    else 2
                )
            )
            return row["context"]["section"], row["group_key"], priority, row["node_id"]

        ordered = []

        def visit(row, depth):
            """Добавляет позицию и её детей в список с глубиной вложенности"""
            row["depth"] = depth
            ordered.append(row)
            for child in sorted(children[row["node_id"]], key=order):
                visit(child, depth + 1)

        for root in sorted(children[None], key=order):
            visit(root, 0)
        return ordered

    @classmethod
    async def preview(cls, session, passport_id, data):
        """Проверяет выбор и показывает состав будущей замены"""
        _, nodes, states, equipment, by_code = await PassportPositionService.load(
            session, passport_id, data["fault_date"], data.get("case_id")
        )
        PassportPositionService.validate_links(
            nodes,
            states,
            by_code,
            data.get("passport_links", []),
            data["component_equipment_id"],
            data.get("element_equipment_id"),
            data["section_mask"],
            equipment=equipment,
        )
        return cls.plan(
            nodes,
            states,
            equipment,
            by_code,
            data["passport_links"],
            data["repair_type_id"],
        )

    @classmethod
    def replacement_state(cls, item, value, equipment, has_children=False):
        """Проверяет и собирает данные установленного оборудования"""
        old = item["before_state"]
        new: dict[str, Any] = dict(old)
        new.pop("_installation_case_id", None)
        new.pop("_removed_file_identity", None)
        eid = value.get("equipment_id", old.get("equipment_id"))
        allowed = {v["id"] for v in item["allowed_types"]}
        if item["scope"] == "kmb" and eid != old.get("equipment_id"):
            PassportPositionService.fail("Типы внутри КМБ менять нельзя")
        if (
            item["scope"] != "kmb"
            and eid != old.get("equipment_id")
            and eid not in allowed
        ):
            PassportPositionService.fail("Новый тип относится к другому семейству")
        if eid != old.get("equipment_id") and has_children:
            PassportPositionService.fail(
                "У смены типа есть дети. Сначала уточните соответствие состава нового типа в паспорте."
            )
        serial = PassportPositionService.clean(value.get("serial_number")) or "б/н"
        manufacture = PassportPositionService.clean(value.get("manufacture_date_text"))
        if item["required_serial"] and (
            not serial or serial.casefold() in ("б/н", "-", "—")
        ):
            PassportPositionService.fail("При смене КМБ обязательны номера КП и ТЭД")
        if manufacture and any(c.isalpha() for c in manufacture):
            PassportPositionService.fail("Дата изготовления не должна содержать буквы")
        full_date = None
        if manufacture:
            for fmt in ("%d.%m.%Y", "%Y-%m-%d"):
                try:
                    full_date = datetime.strptime(manufacture, fmt).date().isoformat()
                    break
                except ValueError:
                    pass
        eq = equipment.get(eid, {})
        new.update(
            equipment_id=eid,
            equipment_name=eq.get("name"),
            serial_number=serial,
            manufacture_date_text=manufacture,
            manufacture_date=full_date,
            supplier_id=eq.get("supplier_id"),
            manufacturer=None,
            install_date=None,
        )
        new["tree_name"] = PassportPositionService.equipment_tree_name(
            old, eq.get("name"), item["context"]
        )
        if eid != old.get("equipment_id"):
            new["designation"] = None
            new["full_name"] = None
        return new
