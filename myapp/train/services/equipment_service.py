from sqlalchemy import func, or_, select

from myapp.models.auxiliaries import Supplier
from myapp.models.repair_case_equipment import RepairCaseEquipment as Case
from myapp.train.models.case_details import TrainCaseDetails
from myapp.services.case_events import notify_case_change
from myapp.train.models.equipment import TrainEquipment
from myapp.utils.equipment_hierarchy import inherited_equipment_value


async def equipment_details(session):
    """Разрешает свойства всех позиций по ближайшему родителю двумя запросами"""
    equipment = {e.id: e for e in (await session.scalars(select(TrainEquipment))).all()}
    suppliers = dict(
        (await session.execute(select(Supplier.id, Supplier.supplier_name))).all()
    )
    result = {}
    for equipment_id, item in equipment.items():
        supplier_id = inherited_equipment_value(equipment_id, equipment, "supplier_id")
        result[equipment_id] = dict(
            name=item.equipment_name,
            parent_id=item.parent_id,
            level=item.level,
            designation=item.designation,
            supplier_id=supplier_id,
            supplier=suppliers.get(supplier_id),
            manufacturer=inherited_equipment_value(
                equipment_id, equipment, "manufacturer"
            ),
        )
    return result


async def refresh_case_suppliers(session, equipment_id):
    """Пересчитывает поставщика только у поездных случаев с затронутым оборудованием"""
    equipment = {
        item.id: item for item in (await session.scalars(select(TrainEquipment))).all()
    }
    inherited_children = {}
    for item in equipment.values():
        if item.supplier_id is None:
            inherited_children.setdefault(item.parent_id, []).append(item.id)
    affected = {equipment_id}
    pending = [equipment_id]
    while pending:
        for child_id in inherited_children.get(pending.pop(), ()):
            if child_id not in affected:
                affected.add(child_id)
                pending.append(child_id)

    current_leaf = func.coalesce(
        TrainCaseDetails.element_id, TrainCaseDetails.component_id, TrainCaseDetails.equipment_id
    )
    installed_leaf = func.coalesce(
        TrainCaseDetails.new_element_id, TrainCaseDetails.new_component_id, TrainCaseDetails.new_equipment_id
    )
    rows = (await session.execute(
        select(Case, current_leaf, installed_leaf)
        .join(TrainCaseDetails, TrainCaseDetails.case_id == Case.id)
        .where(Case.direction == "train", or_(current_leaf.in_(affected), installed_leaf.in_(affected)))
        .order_by(Case.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )).all()
    changed_any = False
    for case, current_id, installed_id in rows:
        changed = False
        for leaf, supplier_field in ((current_id, "supplier_id"), (installed_id, "new_supplier_id")):
            if leaf not in affected:
                continue
            supplier_id = inherited_equipment_value(leaf, equipment, "supplier_id")
            if getattr(case, supplier_field) != supplier_id:
                setattr(case, supplier_field, supplier_id)
                changed = True
        if changed:
            case.revision += 1
            changed_any = True
    if changed_any:
        await notify_case_change(session, "train")
