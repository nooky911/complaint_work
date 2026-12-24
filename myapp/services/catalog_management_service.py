from sqlalchemy.dialects.postgresql import JSONPATH, insert
from fastapi import HTTPException
from sqlalchemy import select, delete, func, or_, cast, Table
from sqlalchemy.ext.asyncio import AsyncSession

from myapp.database.base import Base
from myapp.database.query_builders.query_case_builders import numbered_cases
from myapp.database.transactional import transactional
from myapp.loco.models.equipment import Equipment, EquipmentMalfunction
from myapp.train.models.equipment import TrainEquipment, TrainEquipmentMalfunction
from myapp.models.auxiliaries import Supplier
from myapp.models.malfunctions import Malfunction
from myapp.schemas.catalogs import MalfunctionUpdate, SupplierUpdate
from myapp.models.product_passports import (
    ProductPassportEventItem,
    ProductPassportNode,
    CasePassportLink,
    ProductPassportEvent,
)
from myapp.models.repair_case_equipment import RepairCaseEquipment as Case
from myapp.utils.equipment_hierarchy import inherited_equipment_value
from myapp.services.reference_service import ReferenceService
from myapp.services.cache_service import cache
from myapp.train.services.equipment_service import refresh_case_suppliers as refresh_train_case_suppliers


def authorize_catalog(user, direction):
    """Разрешает редактору только свой справочник при выданном администратором доступе"""
    if (
        not user.is_active
        or user.restricted_access
        or not (
            user.role == "superadmin"
            or user.role == "editor"
            and user.direction in (direction, "both")
            and user.can_manage_equipment
        )
    ):
        raise HTTPException(
            403, "Нет разрешения на управление оборудованием этого раздела"
        )


def catalog_models(direction):
    """Выбирает раздельные таблицы оборудования и связей"""
    return (
        (TrainEquipment, TrainEquipmentMalfunction)
        if direction == "train"
        else (Equipment, EquipmentMalfunction)
    )


async def catalog_data(session, direction):
    """Возвращает дерево и общие справочники для единого редактора"""
    model, link = catalog_models(direction)
    columns = Base.metadata.tables[model.__tablename__].c
    link_columns = Base.metadata.tables[link.__tablename__].c
    items = (await session.scalars(select(model).order_by(columns.id))).all()
    by_id = {item.id: item for item in items}
    references = await ReferenceService.get_common_references()
    links = (
        await session.execute(
            select(link_columns.equipment_id, link_columns.malfunction_id)
        )
    ).all()
    return dict(
        equipment=[
            dict(
                id=item.id,
                name=item.equipment_name,
                parent_id=item.parent_id,
                supplier_id=item.supplier_id,
                effective_supplier_id=inherited_equipment_value(
                    item.id, by_id, "supplier_id"
                ),
            )
            for item in items
        ],
        suppliers=references["suppliers"],
        malfunctions=references["malfunctions"],
        links=[dict(equipment_id=e, malfunction_id=m) for e, m in links],
    )


@transactional
async def save_catalog_item(session, direction, equipment_id, data):
    """Создаёт или изменяет позицию и её явного поставщика без перемещения ветки"""
    model, _ = catalog_models(direction)
    columns = Base.metadata.tables[model.__tablename__].c
    name = data.name.strip()
    if not name:
        raise HTTPException(422, "Введите наименование")
    if data.supplier_id and not await session.get(Supplier, data.supplier_id):
        raise HTTPException(422, "Поставщик не найден")
    if equipment_id:
        item = await session.scalar(
            select(model).where(columns.id == equipment_id).with_for_update()
        )
        if not item:
            raise HTTPException(404, "Оборудование не найдено")
    else:
        parent = await session.get(model, data.parent_id) if data.parent_id else None
        if data.parent_id and not parent:
            raise HTTPException(404, "Родитель не найден")
        item = model(parent_id=data.parent_id)
        if direction == "train":
            item.level = parent.level + 1 if parent else 1
            if item.level > 4:
                raise HTTPException(422, "Допустимо не более четырёх уровней")
        else:
            depth = 0
            current = parent
            while current:
                depth += 1
                current = (
                    await session.get(model, current.parent_id)
                    if current.parent_id
                    else None
                )
            if depth > 4:
                raise HTTPException(422, "Допустимо не более пяти уровней")
    duplicate = await session.scalar(
        select(columns.id).where(
            columns.parent_id == item.parent_id,
            func.lower(columns.equipment_name) == name.lower(),
            columns.id != equipment_id,
        )
    )
    if duplicate:
        raise HTTPException(409, "Такое оборудование уже есть у этого родителя")
    previous_supplier = item.supplier_id
    item.equipment_name = name
    item.supplier_id = data.supplier_id
    if not equipment_id:
        session.add(item)
    await session.flush()
    if previous_supplier != item.supplier_id:
        if direction == "loco":
            from myapp.loco.services.equipment_service import EquipmentService

            await EquipmentService.refresh_case_suppliers(session, item.id)
        else:
            await refresh_train_case_suppliers(session, item.id)
    cache.clear_after_commit(session)
    return dict(id=item.id)


@transactional
async def get_or_create_supplier(
    session: AsyncSession, name: str
) -> tuple[Supplier, bool]:
    """Найти поставщика по имени или создать нового, если его нет"""

    stmt = select(Supplier).where(Supplier.supplier_name == name)
    supplier = (await session.execute(stmt)).scalar_one_or_none()

    was_created = False
    if not supplier:
        supplier = Supplier(supplier_name=name)
        session.add(supplier)
        await session.flush()
        was_created = True
        cache.clear_after_commit(session)

    return supplier, was_created


async def _rename_reference(
    session: AsyncSession, model, item_id: int, name_field, new_name: str | None,
    *, not_found: str, name_taken: str,
):
    """Переименовывает запись справочника и обновляет кэш после коммита"""
    item = await session.get(model, item_id)
    if not item:
        raise ValueError(not_found)

    if new_name:
        stmt = select(model).where(name_field == new_name)
        existing = (await session.execute(stmt)).scalar_one_or_none()
        if existing and existing.id != item_id:
            raise ValueError(name_taken)
        setattr(item, name_field.key, new_name)

    await session.flush()
    cache.clear_after_commit(session)
    return item


@transactional
async def update_supplier(
    session: AsyncSession, supplier_id: int, data: SupplierUpdate
) -> Supplier:
    """Редактирует имя Поставщика"""
    return await _rename_reference(
        session, Supplier, supplier_id, Supplier.supplier_name, data.supplier_name,
        not_found=f"Поставщик с ID {supplier_id} не найден",
        name_taken=f"Поставщик '{data.supplier_name}' уже есть в справочнике",
    )


@transactional
async def delete_supplier(session: AsyncSession, supplier_id: int) -> bool:
    """Удаляет справочник с общей проверкой ссылок обоих направлений"""
    await delete_catalog_reference(session, "suppliers", supplier_id)
    return True


@transactional
async def get_or_create_malfunction(
    session: AsyncSession, name: str
) -> Malfunction:
    """Найти или создать неисправность"""

    stmt = select(Malfunction).where(Malfunction.defect_name == name)
    malf = (await session.execute(stmt)).scalar_one_or_none()
    if not malf:
        malf = Malfunction(defect_name=name)
        session.add(malf)
        await session.flush()
        cache.clear_after_commit(session)
    return malf


@transactional
async def update_malfunction(
    session: AsyncSession, malf_id: int, data: MalfunctionUpdate
) -> Malfunction:
    """Редактирует имя неисправности"""
    return await _rename_reference(
        session, Malfunction, malf_id, Malfunction.defect_name, data.defect_name,
        not_found=f"Неисправность с ID {malf_id} не найдена",
        name_taken=f"Неисправность '{data.defect_name}' уже есть в справочнике",
    )


@transactional
async def delete_malfunction(session: AsyncSession, malf_id: int) -> bool:
    """Удаляет справочник с общей проверкой ссылок обоих направлений"""
    await delete_catalog_reference(session, "malfunctions", malf_id)
    return True



@transactional
async def save_catalog_reference(session, kind, reference_id, name):
    """Создаёт или переименовывает общий справочник с одним сбросом кэша после записи"""
    name = name.strip()
    if not name:
        raise HTTPException(422, "Введите название")
    if kind == "suppliers":
        if reference_id:
            item = await update_supplier(
                session, reference_id, SupplierUpdate(supplier_name=name)
            )
        else:
            item, _ = await get_or_create_supplier(session, name)
    elif reference_id:
        item = await update_malfunction(
            session, reference_id, MalfunctionUpdate(defect_name=name)
        )
    else:
        item = await session.scalar(
            select(Malfunction).where(Malfunction.defect_name == name)
        )
        if item is None:
            item = Malfunction(defect_name=name)
            session.add(item)
            await session.flush()
    cache.clear_after_commit(session)
    return dict(id=item.id)


@transactional
async def delete_catalog_reference(session, kind, reference_id):
    """Запрещает удаление используемых записей и возвращает случаи обоих разделов"""
    model = Supplier if kind == "suppliers" else Malfunction
    columns = Base.metadata.tables[model.__tablename__].c
    item = await session.scalar(
        select(model).where(columns.id == reference_id).with_for_update()
    )
    if not item:
        raise HTTPException(404, "Запись не найдена")
    condition = (
        or_(Case.supplier_id == reference_id, Case.new_supplier_id == reference_id)
        if kind == "suppliers"
        else Case.malfunction_id == reference_id
    )
    numbered = numbered_cases()
    cases = (
        await session.execute(
            select(Case.direction, numbered.c.display_number)
            .join(Case, Case.id == numbered.c.id)
            .where(condition)
            .order_by(Case.direction, numbered.c.display_number)
        )
    ).all()
    if cases:
        raise HTTPException(
            409,
            dict(
                message="Удаление запрещено: запись используется в случаях",
                cases=[dict(direction=d, number=n) for d, n in cases],
            ),
        )
    if kind == "suppliers" and await session.scalar(
        select(ProductPassportEventItem.id)
        .where(
            or_(
                ProductPassportEventItem.before_state["supplier_id"].astext
                == str(reference_id),
                ProductPassportEventItem.after_state["supplier_id"].astext
                == str(reference_id),
            )
        )
        .limit(1)
    ):
        raise HTTPException(
            409,
            dict(
                message="Удаление запрещено: поставщик используется в истории паспортов",
                cases=[],
            ),
        )
    if kind == "suppliers":
        for owner, column in (
            (ProductPassportNode, ProductPassportNode.baseline_state),
            (CasePassportLink, CasePassportLink.selected_state),
            (ProductPassportEvent, ProductPassportEvent.case_snapshot),
        ):
            if await session.scalar(
                select(Base.metadata.tables[owner.__tablename__].c.id)
                .where(
                    func.jsonb_path_exists(
                        column,
                        cast("$.**.supplier_id ? (@ == $id)", JSONPATH),
                        func.jsonb_build_object("id", reference_id),
                    )
                )
                .limit(1)
            ):
                raise HTTPException(
                    409,
                    dict(
                        message="Удаление запрещено: поставщик сохранён в истории паспортов",
                        cases=[],
                    ),
                )
    target = model.__tablename__
    removable = []
    table: Table
    for table in Base.metadata.sorted_tables:
        for column in table.columns:
            if not any(fk.column.table.name == target for fk in column.foreign_keys):
                continue
            if kind == "malfunctions" and table.name in (
                "loco_equipment_malfunctions",
                "train_equipment_malfunctions",
            ):
                removable.append((table, column))
                continue
            if (
                await session.scalar(
                    select(column).where(column == reference_id).limit(1)
                )
                is not None
            ):
                raise HTTPException(
                    409,
                    dict(
                        message="Удаление запрещено: запись используется в оборудовании, паспортах или правилах связи",
                        cases=[],
                    ),
                )
    for table, column in removable:
        await session.execute(delete(table).where(column == reference_id))
    await session.delete(item)
    await session.flush()
    cache.clear_after_commit(session)
    return dict(deleted=True)


@transactional
async def copy_equipment_malfunctions(session, direction, target_id, source_id):
    """Добавляет связи другого оборудования своего раздела без дублей и замены имеющихся"""
    model, link = catalog_models(direction)
    columns = Base.metadata.tables[model.__tablename__].c
    link_columns = Base.metadata.tables[link.__tablename__].c
    if source_id == target_id:
        raise HTTPException(422, "Выберите другое оборудование")
    items = (
        await session.scalars(
            select(model)
            .where(columns.id.in_([target_id, source_id]))
            .order_by(columns.id)
            .with_for_update()
        )
    ).all()
    if {item.id for item in items} != {target_id, source_id}:
        raise HTTPException(404, "Оборудование не найдено в этом разделе")
    source_ids = sorted(
        set(
            (
                await session.scalars(
                    select(link_columns.malfunction_id).where(
                        link_columns.equipment_id == source_id
                    )
                )
            ).all()
        )
    )
    if not source_ids:
        return dict(added=0, skipped=0)
    added = await _insert_malfunction_links(session, link, target_id, source_ids)
    cache.clear_after_commit(session)
    return dict(added=added, skipped=len(source_ids) - added)


async def _insert_malfunction_links(session, link, equipment_id, ids):
    """Добавляет связи одним запросом и пропускает уже существующие"""

    if not ids:
        return 0
    link_columns = Base.metadata.tables[link.__tablename__].c
    statement = insert(link).values(
        [dict(equipment_id=equipment_id, malfunction_id=value) for value in ids]
    )
    return len(
        (
            await session.scalars(
                statement.on_conflict_do_nothing(
                    index_elements=["equipment_id", "malfunction_id"]
                ).returning(link_columns.malfunction_id)
            )
        ).all()
    )


@transactional
async def set_catalog_malfunction_link(
    session, direction, equipment_id, malfunction_id, *, linked: bool
):
    """Устанавливает или снимает связь в таблице выбранного направления без дублей"""
    model, link = catalog_models(direction)
    if not await session.get(model, equipment_id) or not await session.get(
        Malfunction, malfunction_id
    ):
        raise HTTPException(404, "Запись не найдена")
    if linked:
        await _insert_malfunction_links(session, link, equipment_id, [malfunction_id])
    else:
        await session.execute(
            delete(link).where(
                link.equipment_id == equipment_id, link.malfunction_id == malfunction_id
            )
        )
    await session.flush()
    cache.clear_after_commit(session)
    return dict(saved=True)


@transactional
async def attach_catalog_malfunctions(session, direction, equipment_id, ids):
    """Проверяет весь набор неисправностей перед атомарной привязкой"""
    model, link = catalog_models(direction)
    columns = Base.metadata.tables[model.__tablename__].c
    if not await session.scalar(
        select(columns.id).where(columns.id == equipment_id).with_for_update()
    ):
        raise HTTPException(404, "Оборудование не найдено")
    ids = sorted(set(ids))
    existing = set(
        (
            await session.scalars(select(Malfunction.id).where(Malfunction.id.in_(ids)))
        ).all()
    )
    if existing != set(ids):
        raise HTTPException(
            422, "Одна из выбранных неисправностей больше не существует"
        )
    added = await _insert_malfunction_links(session, link, equipment_id, ids)
    cache.clear_after_commit(session)
    return dict(added=added, skipped=len(ids) - added)
