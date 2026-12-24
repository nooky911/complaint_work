import asyncio
from typing import Any
from sqlalchemy import asc, select

from myapp.constants.filter_constants import DB_SEMAPHORE_LIMIT
from myapp.database.base import async_session_maker
from myapp.models.auxiliaries import (
    DestinationType,
    EquipmentOwner,
    FaultDiscoveryPlace,
    LocomotiveModel,
    RegionalCenter,
    RepairPerformer,
    RepairType,
    Supplier,
)
from myapp.loco.models.equipment import EquipmentMalfunction
from myapp.models.malfunctions import Malfunction
from myapp.models.warranty_work import (
    DecisionSummary,
    InvestigationReason,
    NotificationSummary,
    ResearchStatus,
    ResponseSummary,
)
from myapp.models.waybill_docs import ShippingProvider
from myapp.services.cache_service import cached
from myapp.services.warranty_service import WarrantyService
from myapp.train.models.equipment import TrainEquipment, TrainEquipmentMalfunction
from myapp.train.models.train_models import TrainModel


class ReferenceService:
    """Сервис для работы со справочниками"""

    TRAIN_INSPECTIONS = ("Инспекция Ⅵ", "Инспекция Ⅰ1", "Инспекция Ⅰ2", "Инспекция Ⅰ3")
    _db_semaphore = asyncio.Semaphore(DB_SEMAPHORE_LIMIT)

    @classmethod
    def discovery_allowed(cls, name: str, direction: str) -> bool:
        """Разрешает эксплуатацию обоим направлениям, инспекции только поездам"""
        if direction == "train":
            return name in cls.TRAIN_INSPECTIONS or name.casefold().strip() in (
                "эксплуатация",
                "эксплуатации",
            )
        return not name.casefold().strip().startswith("инспекция")

    @staticmethod
    def _map_to_id_name(rows) -> list[dict]:
        """Вспомогательная функция для формирования стандартного списка id/name"""
        return [{"id": r[0], "name": r[1]} for r in rows]

    @classmethod
    async def _execute_tasks(cls, tasks: list[tuple[str, Any]]) -> dict[str, Any]:
        """Метод для параллельного выполнения запросов"""

        async def run_query(name, stmt):
            async with cls._db_semaphore:
                async with async_session_maker() as session:
                    result = await session.execute(stmt)
                    return name, result.all()

        results = await asyncio.gather(*(run_query(name, stmt) for name, stmt in tasks))
        return {name: rows for name, rows in results}

    @classmethod
    async def get_case_form_references(cls) -> dict[str, Any]:
        """Собирает справочники локомотивной формы; общий кэш используется и поездами"""
        common, loco = await asyncio.gather(
            cls.get_common_references(), cls._get_loco_references()
        )
        return {**common, **loco}

    @staticmethod
    @cached(ttl_seconds=600)
    async def _get_loco_references() -> dict[str, Any]:
        """Кэширует справочники локомотивной формы"""
        res_dict = await ReferenceService._execute_tasks([
            (
                "locomotive_models",
                select(LocomotiveModel.id, LocomotiveModel.locomotive_model_name),
            ),
            (
                "fault_discovery_places",
                select(
                    FaultDiscoveryPlace.id,
                    FaultDiscoveryPlace.fault_discovery_places_name,
                ).where(
                    ~FaultDiscoveryPlace.fault_discovery_places_name.ilike("инспекция%")
                ),
            ),
            (
                "equipment_malfunctions",
                select(
                    EquipmentMalfunction.equipment_id,
                    EquipmentMalfunction.malfunction_id,
                ),
            ),
        ])
        return {
            "locomotive_models": ReferenceService._map_to_id_name(
                res_dict["locomotive_models"]
            ),
            "fault_discovered_at": ReferenceService._map_to_id_name(
                res_dict["fault_discovery_places"]
            ),
            "equipment_malfunctions": [
                {"equipment_id": r[0], "malfunction_id": r[1]}
                for r in res_dict["equipment_malfunctions"]
            ],
        }

    @staticmethod
    @cached(ttl_seconds=600)
    async def get_common_references() -> dict[str, Any]:
        """Кэширует общие справочники обоих направлений"""

        tasks = [
            (
                "regional_centers",
                select(RegionalCenter.id, RegionalCenter.regional_center_name),
            ),
            (
                "repair_types",
                select(
                    RepairType.id,
                    RepairType.repair_types_name,
                    RepairType.auto_fill_strategy,
                ),
            ),
            (
                "equipment_owners",
                select(EquipmentOwner.id, EquipmentOwner.equipment_owners_name),
            ),
            (
                "repair_performers",
                select(RepairPerformer.id, RepairPerformer.repair_performers_name),
            ),
            (
                "destination_types",
                select(DestinationType.id, DestinationType.destination_types_name),
            ),
            (
                "malfunctions",
                select(Malfunction.id, Malfunction.defect_name),
            ),
            (
                "suppliers",
                select(Supplier.id, Supplier.supplier_name),
            ),
            (
                "notification_summaries",
                select(
                    NotificationSummary.id,
                    NotificationSummary.notification_summary_name,
                ),
            ),
            (
                "response_summaries",
                select(ResponseSummary.id, ResponseSummary.response_summary_name),
            ),
            (
                "decision_summaries",
                select(DecisionSummary.id, DecisionSummary.decision_summary_name),
            ),
            (
                "research_statuses",
                select(ResearchStatus.id, ResearchStatus.status_name),
            ),
            (
                "investigation_reasons",
                select(InvestigationReason.id, InvestigationReason.reason_name),
            ),
            (
                "shipping_providers",
                select(ShippingProvider.id, ShippingProvider.name_provider),
            ),
        ]

        res_dict = await ReferenceService._execute_tasks(tasks)

        return {
            "regional_centers": ReferenceService._map_to_id_name(
                res_dict["regional_centers"]
            ),
            "repair_types": [
                {"id": r[0], "name": r[1], "auto_fill_strategy": r[2]}
                for r in res_dict["repair_types"]
            ],
            "equipment_owners": ReferenceService._map_to_id_name(
                res_dict["equipment_owners"]
            ),
            "performed_by": ReferenceService._map_to_id_name(
                res_dict["repair_performers"]
            ),
            "destinations": ReferenceService._map_to_id_name(
                res_dict["destination_types"]
            ),
            "malfunctions": ReferenceService._map_to_id_name(res_dict["malfunctions"]),
            "suppliers": ReferenceService._map_to_id_name(res_dict["suppliers"]),
            "notification_summaries": ReferenceService._map_to_id_name(
                res_dict["notification_summaries"]
            ),
            "response_summaries": ReferenceService._map_to_id_name(
                res_dict["response_summaries"]
            ),
            "decision_summaries": ReferenceService._map_to_id_name(
                res_dict["decision_summaries"]
            ),
            "research_statuses": ReferenceService._map_to_id_name(
                res_dict["research_statuses"]
            ),
            "investigation_reasons": ReferenceService._map_to_id_name(
                res_dict["investigation_reasons"]
            ),
            "shipping_providers": ReferenceService._map_to_id_name(
                res_dict["shipping_providers"]
            ),
        }

    @classmethod
    async def get_train_case_form_references(cls, session) -> dict[str, Any]:
        """Дополняет общие справочники поездным деревом и разрешёнными вариантами"""
        result = WarrantyService.filter_train_references(
            await cls.get_common_references()
        )
        result["repair_types"] = [
            item for item in result.get("repair_types", []) if item["id"] != 8
        ]
        result["fault_discovered_at"] = [
            dict(id=e.id, name=e.name)
            for e in (await session.scalars(select(FaultDiscoveryPlace))).all()
            if cls.discovery_allowed(e.name, "train")
        ]
        result["train_models"] = [
            dict(id=m.id, name=m.train_model_name)
            for m in (await session.scalars(select(TrainModel))).all()
        ]
        result["equipment"] = [
            dict(
                id=e.id,
                name=e.equipment_name,
                parent_id=e.parent_id,
                level=e.level,
                supplier_id=e.supplier_id,
                designation=e.designation,
            )
            for e in (
                await session.scalars(select(TrainEquipment).order_by(TrainEquipment.id))
            ).all()
        ]
        result["equipment_malfunctions"] = [
            dict(equipment_id=e, malfunction_id=m)
            for e, m in (
                await session.execute(
                    select(
                        TrainEquipmentMalfunction.equipment_id,
                        TrainEquipmentMalfunction.malfunction_id,
                    )
                )
            ).all()
        ]
        return result

    @staticmethod
    async def get_equipment_management_references() -> dict[str, Any]:
        """Получить справочники, необходимые для редактирования оборудования"""

        tasks = [
            (
                "malfunctions",
                select(Malfunction.id, Malfunction.defect_name).order_by(
                    asc(Malfunction.defect_name)
                ),
            ),
            (
                "suppliers",
                select(Supplier.id, Supplier.supplier_name).order_by(
                    asc(Supplier.supplier_name),
                ),
            ),
            (
                "equipment_malfunctions",
                select(
                    EquipmentMalfunction.equipment_id,
                    EquipmentMalfunction.malfunction_id,
                ),
            ),
        ]

        res_dict = await ReferenceService._execute_tasks(tasks)

        return {
            "malfunctions": ReferenceService._map_to_id_name(res_dict["malfunctions"]),
            "suppliers": ReferenceService._map_to_id_name(res_dict["suppliers"]),
            "equipment_malfunctions": [
                {"equipment_id": r[0], "malfunction_id": r[1]}
                for r in res_dict["equipment_malfunctions"]
            ],
        }
