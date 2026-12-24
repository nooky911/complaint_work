import hashlib
import json
from collections import defaultdict
from fastapi import HTTPException
from sqlalchemy import delete, func, select

from myapp.models.malfunctions import Malfunction
from myapp.models.repair_case_equipment import RepairCaseEquipment
from myapp.train.services.passport_selection_service import (
    train_passport_links,
    train_replacement_plan,
    train_position_context,
)
from myapp.models.product_passports import (
    CasePassportLink,
    ProductPassport,
    ProductPassportEvent,
    ProductPassportEventItem,
    ProductPassportNode,
)
from myapp.database.query_builders.query_case_builders import case_display_number
from myapp.loco.services.equipment_service import EquipmentService
from myapp.services.passports.passport_history_service import (
    PassportHistoryService,
)
from myapp.services.passports.passport_replacement_service import (
    PassportReplacementService,
)
from myapp.services.passports.passport_position_service import (
    PassportPositionService,
)


class PassportCaseService:
    """Связь случая с выбранными позициями паспорта"""

    @staticmethod
    def selection_key(links, states):
        """Считает ключ выбранных экземпляров для проверки дубликатов"""
        if not links:
            return None
        canonical = []
        for link in links:
            row = (link["role"], link["node_id"], link.get("parent_node_id"))
            installation = states[link["node_id"]].get("_installation_case_id")
            # Сохраняем прежний ключ для заводского оборудования в уже перенесённых случаях
            if installation is not None:
                row += (installation,)
            canonical.append(row)
        return hashlib.sha256(json.dumps(sorted(canonical)).encode()).hexdigest()

    @classmethod
    async def sync_case(
        cls,
        session,
        case,
        actor,
        links=None,
        installed=None,
        expected_revision=None,
        force=False,
        train_details=None,
    ) -> bool | None:
        """Сохраняет выбранные экземпляры и изменения паспорта по случаю"""
        existing = (
            await session.scalars(
                select(CasePassportLink).where(CasePassportLink.case_id == case.id)
            )
        ).all()
        previous = await session.scalar(
            select(ProductPassportEvent).where(
                ProductPassportEvent.case_id == case.id,
                ProductPassportEvent.status == "active",
            )
        )
        if expected_revision is not None and expected_revision != case.revision:
            PassportPositionService.fail(
                "Случай изменён другим пользователем. Обновите карточку.", "revision"
            )
        if train_details is not None and links is None:
            links = []
        selection_from_record = links is None
        if links is None:
            if not force:
                return None
            links = [
                dict(
                    node_id=x.node_id,
                    role=x.role,
                    version=None,
                    parent_node_id=next(
                        (v.node_id for v in existing if v.id == x.parent_link_id), None
                    ),
                )
                for x in existing
            ]
        if not case.passport_id:
            if links:
                PassportPositionService.fail("Для выбора экземпляров нужен паспорт")
            return None
        await session.execute(
            select(ProductPassport.id)
            .where(ProductPassport.id == case.passport_id)
            .with_for_update()
        )
        _, nodes, states, equipment, by_code = await PassportPositionService.load(
            session, case.passport_id, case.fault_date, case.id
        )
        if train_details is not None:
            links = train_passport_links(
                train_details, nodes, states, by_code, links or None
            )
        same_selection, old_items = await cls._restore_selected_states(
            session, case, existing, previous, links, states, installed, selection_from_record
        )
        plan = cls._validate_selection_and_plan(
            case, links, nodes, states, equipment, by_code, train_details
        )
        supplied = await cls._lock_replacement_positions(
            session, existing, links, plan, installed, old_items, nodes, equipment
        )
        if train_details is not None and links:
            await cls._check_train_passport_duplicate(session, case, links, states)
        cls._fill_removed_equipment(case, links, states)
        pending_items = await cls._prepare_replacement_items(
            session, case, links, plan, supplied, nodes, equipment, by_code, train_details
        )
        if cls._unchanged_train_replacement(
            case, train_details, plan, same_selection, previous, existing,
            links, states, old_items, pending_items,
        ):
            return False
        await cls._save_case_links(
            session, case, links, states, nodes, by_code, train_details
        )
        await cls._update_replacement_history(
            session, case, actor, previous, plan, pending_items
        )
        return bool(existing or links or previous or plan)

    @staticmethod
    async def _restore_selected_states(
        session, case, existing, previous, links, states, installed, selection_from_record
    ):
        """Восстанавливает исходное состояние выбранных экземпляров"""
        same_selection = {(x.node_id, x.role) for x in existing} == {
            (x["node_id"], x["role"]) for x in links
        }
        old_items = (
            (
                await session.scalars(
                    select(ProductPassportEventItem).where(
                        ProductPassportEventItem.event_id == previous.id
                    )
                )
            ).all()
            if previous and (same_selection or installed is None)
            else []
        )
        if same_selection and (
            (previous and previous.effective_date == case.fault_date)
            or (previous is None and selection_from_record)
        ):
            # Сохраняем снятые номера этого случая, даже если предыдущую замену удалили
            original_states = {link.node_id: link.selected_state for link in existing}
            original_states.update({item.node_id: item.before_state for item in old_items})
            for node_id, original in original_states.items():
                current = states.get(node_id, {})
                states[node_id] = (
                    PassportPositionService.with_corrected_type(original, current)
                    if current.get("_type_corrected")
                    and PassportPositionService.same_instance(original, current)
                    else original
                )
        return same_selection, old_items

    @staticmethod
    def _validate_selection_and_plan(
        case, links, nodes, states, equipment, by_code, train_details
    ):
        """Проверяет выбор и рассчитывает состав замены"""
        if train_details is None:
            PassportPositionService.validate_links(
                nodes,
                states,
                by_code,
                links,
                case.component_equipment_id,
                case.element_equipment_id,
                case.section_mask,
                equipment=equipment,
            )
        if train_details is None:
            linked_roles = {link["role"] for link in links}
            if any(
                row["role"] in linked_roles
                for row in (case.manual_faulty_items or [])
            ):
                PassportPositionService.fail(
                    "Для оборудования из паспорта используйте выбор экземпляров",
                    "manual_faulty_items",
                )
        for link in links:
            if (
                link.get("version") is not None
                and link["version"] != nodes[link["node_id"]].version
            ):
                PassportPositionService.fail(
                    "Состав паспорта изменился. Обновите выбор оборудования.",
                    "revision",
                )
        plan = (
            train_replacement_plan(
                nodes,
                states,
                equipment,
                by_code,
                train_details,
                case.repair_type_id,
                links,
            )
            if train_details is not None
            else PassportReplacementService.plan(
                nodes, states, equipment, by_code, links, case.repair_type_id
            )
        )
        return plan

    @staticmethod
    async def _lock_replacement_positions(
        session, existing, links, plan, installed, old_items, nodes, equipment
    ):
        """Проверяет установленный состав, блокирует позиции и фиксирует исходное состояние"""
        if installed is None:
            if plan:
                installed = [{"node_id": i.node_id, **i.after_state} for i in old_items]
            else:
                installed = []
        supplied = {x["node_id"]: x for x in installed}
        if len(supplied) != len(installed) or set(supplied) != set(
            x["node_id"] for x in plan
        ):
            PassportPositionService.fail(
                "Установленный состав не соответствует рассчитанной замене. Обновите строки замены."
            )
        old_node_ids = {x.node_id for x in existing}
        if old_node_ids and not old_node_ids <= set(nodes):
            PassportPositionService.fail(
                "Для изменения локомотива сначала необходимо согласовать прежние паспортные связи"
            )
        # Блокируем выбранные позиции и проверяем, что их состав не изменился
        ids = sorted(
            {x["node_id"] for x in links} | {x["node_id"] for x in plan} | old_node_ids
        )
        locked = (
            (
                await session.scalars(
                    select(ProductPassportNode)
                    .where(ProductPassportNode.id.in_(ids))
                    .order_by(ProductPassportNode.id)
                    .with_for_update()
                )
            ).all()
            if ids
            else []
        )
        for n in locked:
            if n.baseline_state is None:
                n.baseline_state = PassportPositionService.snapshot(n, equipment)
                n.baseline_source = "reviewed_import"
        for value in installed:
            n = nodes[value["node_id"]]
            if value.get("version") is not None and value["version"] != n.version:
                PassportPositionService.fail(
                    "Установленный состав изменился. Обновите строки замены.",
                    "revision",
                )
        return supplied

    @classmethod
    async def _check_train_passport_duplicate(cls, session, case, links, states):
        """Проверяет тот же ключ установленного экземпляра, что и уникальный индекс БД"""
        model = RepairCaseEquipment
        key = cls.selection_key(links, states)
        duplicate = await session.scalar(
            select(model.id).where(
                model.id != case.id,
                model.fault_date == case.fault_date,
                model.passport_id == case.passport_id,
                model.mileage.is_not_distinct_from(case.mileage),
                model.malfunction_id == case.malfunction_id,
                model.passport_selection_key == key,
            ).limit(1)
        )
        if duplicate is not None:
            raise HTTPException(409, "Такой поездной случай уже существует")

    @classmethod
    def _fill_removed_equipment(
        cls, case, links, states
    ):
        """Заполняет данные снятого оборудования и ключ выбора"""
        selected_by_role = {}
        for role in ("component", "element"):
            selected_by_role[role] = [
                states[x["node_id"]] for x in links if x["role"] == role
            ]
            selected = selected_by_role[role]
            if selected:
                setattr(case, role + "_quantity", len(selected))
                setattr(
                    case,
                    role + "_serial_number_old",
                    ", ".join(s.get("serial_number") or "б/н" for s in selected),
                )
                setattr(
                    case,
                    role + "_manufacture_date_old",
                    ", ".join(s.get("manufacture_date_text") or "—" for s in selected),
                )
        case.passport_selection_key = cls.selection_key(links, states)

    @staticmethod
    async def _prepare_replacement_items(
        session, case, links, plan, supplied, nodes, equipment, by_code, train_details
    ):
        """Готовит строки истории замены и заполняет данные установленного оборудования"""
        pending_items = {}
        if plan:
            suppliers = {}
            for eid in {v.get("equipment_id") for v in supplied.values()}:
                suppliers[eid] = (
                    equipment.get(eid, {}).get("supplier_id")
                    if train_details is not None
                    else (
                        await EquipmentService.resolve_supplier(
                            session,
                            equipment_id=eid,
                            locomotive_number=case.locomotive_number,
                            locomotive_model_id=case.locomotive_model_id,
                        )
                        if eid
                        else None
                    )
                )
            for item in plan:
                value = supplied[item["node_id"]]
                if (
                    train_details is not None
                    and item["parent_node_id"] is None
                    and value.get("equipment_id") != item["equipment_id"]
                ):
                    PassportPositionService.fail(
                        "Установленный тип не соответствует выбранной поездной замене"
                    )
                old = item["before_state"]
                new = PassportReplacementService.replacement_state(
                    item,
                    value,
                    equipment,
                    has_children=len(
                        PassportPositionService.descendants(
                            nodes[item["node_id"]], nodes, by_code
                        )
                    )
                    > 1,
                )
                new["supplier_id"] = suppliers.get(new["equipment_id"])
                pending_items[item["node_id"]] = dict(
                    scope=item["scope"], group_key=item["group_key"],
                    position_context=item["context"], before_state=old, after_state=new,
                )
            # В общие поля случая записываем выбранное оборудование без остальных детей КМБ
            for role in ("component", "element"):
                values = [
                    supplied[x["node_id"]]
                    for x in links
                    if x["role"] == role and x["node_id"] in supplied
                ]
                if values:
                    setattr(case, "new_" + role + "_quantity", len(values))
                    setattr(
                        case,
                        role + "_serial_number_new",
                        ", ".join(
                            PassportPositionService.clean(x.get("serial_number"))
                            or "б/н"
                            for x in values
                        ),
                    )
                    setattr(
                        case,
                        role + "_manufacture_date_new",
                        ", ".join(
                            PassportPositionService.clean(
                                x.get("manufacture_date_text")
                            )
                            or "—"
                            for x in values
                        ),
                    )
                    types = {x.get("equipment_id") for x in values}
                    if train_details is None:
                        setattr(
                            case,
                            "new_" + role + "_equipment_id",
                            next(iter(types)) if len(types) == 1 else None,
                        )
            case.new_supplier_id = suppliers.get(
                (
                    train_details.new_element_id
                    or train_details.new_component_id
                    or train_details.new_equipment_id
                )
                if train_details is not None
                else (case.new_element_equipment_id or case.new_component_equipment_id)
            )
        return pending_items

    @staticmethod
    def _unchanged_train_replacement(
        case, train_details, plan, same_selection, previous, existing,
        links, states, old_items, pending_items,
    ):
        """Определяет, можно ли сохранить прежнее поездное событие замены"""
        # Полный поездной PUT передаёт состав даже при правке одной заметки.
        # Проверки версий выше обязательны и при совпадении с сохранённой заменой.
        if (
            train_details is not None and plan and same_selection and previous and previous.case_snapshot
            and previous.passport_id == case.passport_id and previous.effective_date == case.fault_date
            and previous.case_snapshot.get("repair_type_id") == case.repair_type_id
            and previous.case_snapshot.get("malfunction_id") == case.malfunction_id
        ):
            by_link_id = {row.id: row.node_id for row in existing}
            stored_links = {(r.node_id, r.role, by_link_id.get(r.parent_link_id)) for r in existing}
            wanted_links = {(r["node_id"], r["role"], r.get("parent_node_id")) for r in links}
            # Подпись позиции, путь и поставщик из справочника могли измениться
            # без изменения установленного экземпляра: не переписываем его историю.
            def installation(scope, group, state):
                return (scope, group, state.get("equipment_id"), state.get("serial_number"),
                        state.get("manufacture_date_text"))

            old_installations = {
                row.node_id: installation(row.scope, row.group_key, row.after_state) for row in old_items
            }
            new_installations = {
                nid: installation(fields["scope"], fields["group_key"], fields["after_state"])
                for nid, fields in pending_items.items()
            }
            if (
                stored_links == wanted_links
                and all(r.selected_state == states[r.node_id] for r in existing)
                and old_installations == new_installations
            ):
                return True
        return False

    @staticmethod
    async def _save_case_links(
        session, case, links, states, nodes, by_code, train_details
    ):
        """Перезаписывает связи случая с выбранными позициями"""
        # Сначала удаляем связи элементов, затем их родительских компонентов
        await session.execute(
            delete(CasePassportLink).where(
                CasePassportLink.case_id == case.id,
                CasePassportLink.parent_link_id.is_not(None),
            )
        )
        await session.execute(
            delete(CasePassportLink).where(CasePassportLink.case_id == case.id)
        )
        parent_links = {}
        for role in ("component", "element"):
            for order, link in enumerate(x for x in links if x["role"] == role):
                nid = link["node_id"]
                row = CasePassportLink(
                    case_id=case.id,
                    node_id=nid,
                    role=role,
                    parent_link_id=parent_links.get(link.get("parent_node_id")),
                    selected_state=states[nid],
                    position_context=dict(
                        train_position_context(nodes[nid], by_code, train_details)
                        if train_details is not None
                        else PassportPositionService.context(nodes[nid], by_code)
                    ),
                    sort_order=order,
                )
                session.add(row)
                await session.flush()
                if role == "component":
                    parent_links[nid] = row.id

    @staticmethod
    async def _update_replacement_history(
        session, case, actor, previous, plan, pending_items
    ):
        """Обновляет событие замены и пересчитывает историю затронутых позиций"""
        affected = set()
        if previous:
            affected |= await PassportHistoryService.close_event(
                session, previous, actor, "superseded", "Редактирование случая"
            )
        if plan:
            revision = (
                await session.scalar(
                    select(func.max(ProductPassportEvent.revision)).where(
                        ProductPassportEvent.source_case_id == case.id
                    )
                )
                or 0
            ) + 1
            order = (
                previous.day_order
                if previous and previous.effective_date == case.fault_date
                else (
                    await session.scalar(
                        select(func.max(ProductPassportEvent.day_order)).where(
                            ProductPassportEvent.passport_id == case.passport_id,
                            ProductPassportEvent.effective_date == case.fault_date,
                        )
                    )
                    or 0
                )
                + 1
            )
            malfunction = await session.get(Malfunction, case.malfunction_id)
            display = await session.scalar(
                select(case_display_number())
                .select_from(RepairCaseEquipment)
                .where(RepairCaseEquipment.id == case.id)
            )
            event = ProductPassportEvent(
                passport_id=case.passport_id,
                case_id=case.id,
                source_case_id=case.id,
                kind="case_replacement",
                effective_date=case.fault_date,
                day_order=order,
                revision=revision,
                actor_id=actor.id,
                actor_name=actor.full_name or actor.login,
                status="active",
                supersedes_id=previous.id if previous else None,
                case_snapshot={
                    "display_number": display,
                    "creator_id": case.created_by_id,
                    "creator_name": case.created_by_name,
                    "malfunction_id": case.malfunction_id,
                    "malfunction": malfunction.defect_name if malfunction else None,
                    "repair_type_id": case.repair_type_id,
                    "fault_date": case.fault_date.isoformat(),
                },
            )
            session.add(event)
            await session.flush()
            for node_id, fields in pending_items.items():
                session.add(ProductPassportEventItem(
                    event_id=event.id, node_id=node_id, **fields,
                    changed_fields=list(PassportPositionService.INSTANCE_FIELDS),
                ))
                affected.add(node_id)
        await session.flush()
        await PassportHistoryService.recalculate(session, affected)

    @classmethod
    async def case_details(cls, session, case):
        """Добавляет выбранные экземпляры в подробности случая"""
        links = (
            await session.scalars(
                select(CasePassportLink)
                .where(CasePassportLink.case_id == case.id)
                .order_by(CasePassportLink.sort_order, CasePassportLink.id)
            )
        ).all()
        ids = {x.node_id for x in links}
        versions = (
            dict(
                (
                    await session.execute(
                        select(
                            ProductPassportNode.id, ProductPassportNode.version
                        ).where(ProductPassportNode.id.in_(ids))
                    )
                ).all()
            )
            if ids
            else {}
        )
        by_id = {x.id: x for x in links}
        case.passport_links = [
            dict(
                node_id=x.node_id,
                role=x.role,
                version=versions[x.node_id],
                parent_node_id=(
                    by_id[x.parent_link_id].node_id
                    if x.parent_link_id in by_id
                    else None
                ),
                state=x.selected_state,
                context=x.position_context,
            )
            for x in links
        ]
        await cls.attach_replacements(session, [case])
        return case

    @staticmethod
    async def attach_replacements(session, cases):
        """Добавляет установленное оборудование к списку случаев"""
        grouped = defaultdict(list)
        stmt = (
            select(ProductPassportEvent.case_id, ProductPassportEventItem)
            .join(ProductPassportEventItem)
            .where(
                ProductPassportEvent.case_id.in_([c.id for c in cases]),
                ProductPassportEvent.status == "active",
            )
            .order_by(ProductPassportEventItem.id)
        )
        for case_id, item in (await session.execute(stmt)).all():
            grouped[case_id].append(
                dict(
                    node_id=item.node_id,
                    **item.after_state,
                    context=item.position_context,
                    scope=item.scope,
                    group_key=item.group_key,
                )
            )
        for case in cases:
            case.replacement_items = grouped[case.id]

    @classmethod
    async def delete_case(cls, session, case, actor):
        """Отменяет замену и удаляет паспортные связи случая"""
        await session.execute(
            select(ProductPassport.id)
            .where(ProductPassport.id == case.passport_id)
            .with_for_update()
        )
        event = await session.scalar(
            select(ProductPassportEvent).where(
                ProductPassportEvent.case_id == case.id,
                ProductPassportEvent.status == "active",
            )
        )
        if event:
            affected = await PassportHistoryService.close_event(
                session, event, actor, "voided", "Удаление случая"
            )
            await PassportHistoryService.recalculate(session, affected)
        await session.execute(
            delete(CasePassportLink).where(
                CasePassportLink.case_id == case.id,
                CasePassportLink.parent_link_id.is_not(None),
            )
        )
        await session.execute(
            delete(CasePassportLink).where(CasePassportLink.case_id == case.id)
        )
