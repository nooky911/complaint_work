import re
from sqlalchemy import and_, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from myapp.models.auxiliaries import LocomotiveModel
from myapp.train.models.train_models import TrainModel
from myapp.train.services.equipment_service import (
    equipment_details as train_equipment_details,
)
from myapp.models.product_passports import (
    ProductPassport,
    ProductPassportEvent,
    ProductPassportEventItem,
    ProductPassportNode,
)
from myapp.schemas.omega.source import OmegaPassportData
from myapp.schemas.omega.product_passports import (
    ProductPassportModelResponse,
    ProductPassportNodeResponse,
    ProductPassportResponse,
    ProductPassportSearchItem,
)
from myapp.services.passports.product_passport_equipment_service import (
    NumberedPassportLinks,
    ProductPassportEquipmentService,
)
from myapp.loco.services.passport_supplier_service import (
    ProductPassportSupplierService,
)


class ProductPassportService:
    """Поиск и чтение сохранённых паспортов"""

    @staticmethod
    async def composition_token(session: AsyncSession, passport_id: int) -> str | None:
        """Вычисляет отпечаток текущего состава сохранённого паспорта"""
        return await session.scalar(
            text("""
                SELECT md5(coalesce(string_agg(to_jsonb(n)::text, ',' ORDER BY n.id), ''))
                FROM product_passports p
                LEFT JOIN product_passport_nodes n ON n.passport_id = p.id
                WHERE p.id = :passport_id
                GROUP BY p.id
            """),
            {"passport_id": passport_id},
        )

    @staticmethod
    def section_bit(tree_name: str | None, full_name: str | None = None) -> int:
        """Определяет бит секции по её названию"""
        for name in (tree_name, full_name):
            normalized = (name or "").strip().upper()
            if "БУСТЕР" in normalized:
                return 4
            match = re.match(
                r"^СЕКЦИЯ\s+[«\"']?([АAБB])(?=$|[\s»\"'.,:№-])", normalized
            )
            if match:
                return 1 if match[1] in ("А", "A") else 2
        return 0

    @staticmethod
    async def get_section_masks(
        session: AsyncSession, passport_ids: list[int]
    ) -> dict[int, int]:
        """Читает секции только среди непосредственных детей корня паспорта"""
        if not passport_ids:
            return {}
        nodes = ProductPassportNode.__table__
        root = nodes.alias("passport_root")
        rows = (
            await session.execute(
                select(
                    nodes.c.passport_id,
                    nodes.c.tree_name,
                    nodes.c.full_name,
                )
                .select_from(
                    nodes.join(
                        root,
                        and_(
                            nodes.c.passport_id == root.c.passport_id,
                            nodes.c.parent_omega_code == root.c.omega_code,
                        ),
                    )
                )
                .where(
                    root.c.parent_omega_code.is_(None),
                    nodes.c.passport_id.in_(passport_ids),
                )
            )
        ).all()
        masks = {passport_id: 0 for passport_id in passport_ids}
        for passport_id, name, full_name in rows:
            masks[passport_id] |= ProductPassportService.section_bit(name, full_name)
        return masks

    @staticmethod
    def normalized_number(number: str) -> str:
        """Сравнивает числовые номера с ведущими нулями и без них"""
        return (
            number.lstrip("0") or "0"
            if number.isascii() and number.isdigit()
            else number
        )

    @staticmethod
    async def get_models(
        session: AsyncSession,
        direction: str = "loco",
    ) -> list[ProductPassportModelResponse]:
        """Возвращает модели локомотивов, для которых есть паспорта"""
        if direction == "train":
            rows = (
                await session.execute(
                    select(TrainModel.id, TrainModel.train_model_name)
                    .join(ProductPassport)
                    .distinct()
                    .order_by(TrainModel.train_model_name)
                )
            ).all()
            return [
                ProductPassportModelResponse(id=row.id, name=row.train_model_name)
                for row in rows
            ]
        statement = (
            select(LocomotiveModel.id, LocomotiveModel.locomotive_model_name)
            .join(ProductPassport)
            .where(
                or_(
                    ProductPassport.commissioned_at.is_not(None),
                    ProductPassport.selectively_imported,
                )
            )
            .distinct()
            .order_by(LocomotiveModel.locomotive_model_name)
        )
        rows = (await session.execute(statement)).all()
        return [
            ProductPassportModelResponse(id=row.id, name=row.locomotive_model_name)
            for row in rows
        ]

    @staticmethod
    async def search(
        session: AsyncSession,
        locomotive_model_id: int,
        product_number: str,
        limit: int = 20,
        direction: str = "loco",
    ) -> list[ProductPassportSearchItem]:
        """Возвращает паспорта модели и при вводе фильтрует их по началу номера"""
        normalized_number = product_number.strip()
        escaped_number = (
            normalized_number.replace("\\", "\\\\")
            .replace("%", "\\%")
            .replace("_", "\\_")
        )
        statement = (
            select(ProductPassport)
            .where(
                (
                    ProductPassport.train_model_id
                    if direction == "train"
                    else ProductPassport.locomotive_model_id
                )
                == locomotive_model_id,
                or_(
                    ProductPassport.train_model_id.is_not(None),
                    ProductPassport.commissioned_at.is_not(None),
                    ProductPassport.selectively_imported,
                ),
            )
            .order_by(ProductPassport.product_number)
            .limit(limit)
        )
        if escaped_number:
            statement = statement.where(
                ProductPassport.product_number.ilike(f"{escaped_number}%", escape="\\")
            )
        passports = (await session.scalars(statement)).all()
        return [
            ProductPassportSearchItem(
                id=passport.id,
                product_number=passport.product_number,
                omega_name=passport.omega_name,
            )
            for passport in passports
        ]

    @staticmethod
    async def get_by_id(
        session: AsyncSession, passport_id: int
    ) -> ProductPassport | None:
        """Возвращает паспорт вместе с моделью и узлами дерева"""
        statement = (
            select(ProductPassport)
            .options(
                joinedload(ProductPassport.locomotive_model),
                joinedload(ProductPassport.train_model),
                selectinload(ProductPassport.nodes).joinedload(
                    ProductPassportNode.supplier_record
                ),
            )
            .where(
                ProductPassport.id == passport_id,
                or_(
                    ProductPassport.train_model_id.is_not(None),
                    and_(
                        ProductPassport.locomotive_model_id.is_not(None),
                        or_(
                            ProductPassport.commissioned_at.is_not(None),
                            ProductPassport.selectively_imported,
                        ),
                    ),
                ),
            )
        )
        passport = await session.scalar(statement)
        if passport:
            if passport.train_model_id is not None:
                passport.catalogue_details = await train_equipment_details(session)
            changed = set(
                (
                    await session.scalars(
                        select(ProductPassportEventItem.node_id)
                        .join(ProductPassportEvent)
                        .where(
                            ProductPassportEvent.passport_id == passport_id,
                            ProductPassportEvent.status == "active",
                        )
                        .distinct()
                    )
                ).all()
            )
            for node in passport.nodes:
                node.has_history = node.id in changed
            passport.nodes.sort(key=lambda item: (item.level, item.omega_code))
        return passport

    @staticmethod
    def create_model(
        omega_passport: OmegaPassportData,
        product_type: str,
        locomotive_model_id: int,
        product_number: str,
        supplier_ids: dict[str, int] | None = None,
        equipment_index: dict[str, list[tuple[int, int | None]]] | None = None,
        equipment_details: dict[int, tuple[int | None, int | None, str]] | None = None,
        equipment_match_ids: dict[str, tuple[int, int | None]] | None = None,
        equipment_serial_match_ids: (
            dict[tuple[str, int], tuple[int, int | None]] | None
        ) = None,
        numbered_links: NumberedPassportLinks | None = None,
    ) -> ProductPassport:
        """Создаёт модели SQLAlchemy для сохранения паспорта"""
        passport = ProductPassport(
            product_type=product_type,
            locomotive_model_id=locomotive_model_id,
            product_number=product_number,
            omega_root_code=omega_passport.omega_root_code,
            omega_name=omega_passport.omega_name,
        )
        nodes: list[ProductPassportNode] = [
            ProductPassportNode(
                omega_code=node.omega_code,
                parent_omega_code=node.parent_omega_code,
                level=node.level,
                tree_name=node.tree_name,
                full_name=node.full_name,
                article=node.article,
                designation=node.designation,
                serial_number=node.serial_number,
                manufacture_date=node.manufacture_date,
                install_date=node.install_date,
                manufacturer=node.manufacturer,
                omega_supplier_raw=node.omega_supplier_raw,
                stockobj_code=node.stockobj_code,
            )
            for node in omega_passport.nodes
        ]
        passport.nodes = nodes
        if supplier_ids:
            for node in nodes:
                node.supplier_id = ProductPassportSupplierService.resolve_id(
                    locomotive_model_id, node, supplier_ids
                )
        if equipment_index:
            supplier_names = {
                supplier_id: name for name, supplier_id in (supplier_ids or {}).items()
            }
            for node in nodes:
                node.equipment_id = ProductPassportEquipmentService.resolve_id(
                    locomotive_model_id,
                    node,
                    equipment_index,
                    supplier_names,
                    equipment_match_ids,
                    equipment_serial_match_ids,
                )
                match = ProductPassportEquipmentService.resolve_match(
                    node, equipment_match_ids, equipment_serial_match_ids
                )
                if match and match[1] is not None:
                    node.supplier_id = match[1]
            ambiguous_ids = {
                equipment_id
                for candidates in equipment_index.values()
                if len(candidates) > 1
                for equipment_id, _ in candidates
            }
            nodes_by_code = {node.omega_code: node for node in nodes}
            for node in sorted(nodes, key=lambda item: item.level):
                if node.equipment_id not in ambiguous_ids:
                    continue
                parent = nodes_by_code.get(node.parent_omega_code)
                if parent and parent.equipment_id is not None:
                    node.equipment_id = ProductPassportEquipmentService.resolve_id(
                        locomotive_model_id,
                        node,
                        equipment_index,
                        supplier_names,
                        equipment_match_ids,
                        equipment_serial_match_ids,
                        parent.equipment_id,
                    )
            if locomotive_model_id in (3, 7):
                for node in sorted(nodes, key=lambda item: item.level):
                    if node.equipment_id is not None:
                        continue
                    parent = nodes_by_code.get(node.parent_omega_code)
                    if parent and parent.equipment_id is not None:
                        node.equipment_id = ProductPassportEquipmentService.resolve_id(
                            locomotive_model_id,
                            node,
                            equipment_index,
                            supplier_names,
                            equipment_match_ids,
                            equipment_serial_match_ids,
                            parent.equipment_id,
                        )
            redundant = ProductPassportEquipmentService.redundant_parents(
                [
                    (0, node.omega_code, node.parent_omega_code, node.equipment_id)
                    for node in nodes
                ]
            )
            for node in nodes:
                if (0, node.omega_code) in redundant:
                    node.equipment_id = None
        if locomotive_model_id in (3, 7) and supplier_ids:
            for node in nodes:
                node.supplier_id = ProductPassportSupplierService.resolve_8_id(
                    node,
                    supplier_ids,
                    equipment_details or {},
                )
        ProductPassportEquipmentService.inherit_numbered_links(
            locomotive_model_id, nodes, numbered_links
        )
        return passport

    @staticmethod
    def to_response(passport: ProductPassport) -> ProductPassportResponse:
        """Убирает технические поля Omega из ответа для интерфейса"""
        catalogue = getattr(passport, "catalogue_details", {})
        node_ids = {node.omega_code: node.id for node in passport.nodes}
        nodes = [
            ProductPassportNodeResponse(
                id=node.id,
                parent_id=node_ids.get(node.parent_omega_code),
                tree_name=(
                    node.tree_name.replace(
                        "Шаф блока аппаратов", "Шкаф блока аппаратов", 1
                    ).replace("Блок входныс сигналов", "Блок входных сигналов", 1)
                ),
                full_name=node.full_name,
                article=node.article,
                designation=node.designation,
                serial_number=node.serial_number,
                manufacture_date=node.manufacture_date_text or node.manufacture_date,
                version=node.version,
                has_history=getattr(node, "has_history", False),
                direction="train" if passport.train_model_id is not None else "loco",
                install_date=node.install_date,
                manufacturer=(
                    catalogue[node.train_equipment_id]["manufacturer"]
                    if node.train_equipment_id in catalogue
                    else node.manufacturer
                ),
                supplier=(
                    catalogue[node.train_equipment_id]["supplier"]
                    if node.train_equipment_id in catalogue
                    else (
                        node.supplier_record.supplier_name
                        if node.supplier_record
                        else (
                            None
                            if passport.locomotive_model_id in (1, 6)
                            and ProductPassportSupplierService.is_26t_amortizer(
                                node.tree_name, node.designation
                            )
                            else node.omega_supplier_raw
                        )
                    )
                ),
                supplier_id=(
                    catalogue[node.train_equipment_id]["supplier_id"]
                    if node.train_equipment_id in catalogue
                    else node.supplier_id
                ),
                equipment_id=(
                    node.train_equipment_id
                    if passport.train_model_id is not None
                    else node.equipment_id
                ),
            )
            for node in passport.nodes
            if node.is_present
        ]
        return ProductPassportResponse(
            id=passport.id,
            product_type=passport.product_type,
            locomotive_model_id=passport.locomotive_model_id,
            locomotive_model_name=(
                passport.locomotive_model_name
                if passport.locomotive_model_id is not None
                else None
            ),
            train_model_id=passport.train_model_id,
            train_model_name=(
                passport.train_model.train_model_name
                if passport.train_model_id is not None
                else None
            ),
            direction="train" if passport.train_model_id is not None else "loco",
            product_number=passport.product_number,
            omega_name=passport.omega_name,
            commissioned_at=passport.commissioned_at,
            imported_at=passport.imported_at,
            nodes=nodes,
        )
