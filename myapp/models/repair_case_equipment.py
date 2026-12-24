from sqlalchemy import (
    Boolean,
    Uuid,
    Integer,
    String,
    Date,
    Text,
    ForeignKey,
    CheckConstraint,
    TIMESTAMP,
    text,
    Index,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship, Mapped, mapped_column
from datetime import date, datetime, timezone
from uuid import UUID

from myapp.database.base import Base
from myapp.constants.case_lock import lock_expires_at


# Основная таблица со случаями неисправности
class RepairCaseEquipment(Base):
    __tablename__ = "repair_case_equipment"

    @property
    def lock_expires_at(self):
        return lock_expires_at(self.locked_at)

    @property
    def display_editor_id(self):
        if self._has_last_editor:
            return self.last_edited_by_id
        if self.created_by_id is not None or self.created_by_name is not None:
            return self.created_by_id
        return self.user_id

    @property
    def display_editor_name(self):
        return self.last_edited_by_name if self._has_last_editor else self.created_by_name

    @property
    def _has_last_editor(self):
        return (
            self.last_edited_by_id is not None
            or self.last_edited_by_name is not None
            or self.last_edited_at is not None
        )

    def record_edit(self, actor):
        """Сохраняет автора правки независимо от команды и создателя случая"""
        self.last_edited_by_id = actor.id
        self.last_edited_by_name = actor.full_name or actor.login
        self.last_edited_at = datetime.now(timezone.utc)

    # Индексы для оптимизации фильтров
    __table_args__ = (
        CheckConstraint(
            "edit_team_id IS NULL OR direction = 'loco'",
            name="ck_case_edit_team_membership",
        ),
        Index("idx_repair_case_equipment_malfunction_id", "malfunction_id"),
        Index(
            "idx_repair_case_equipment_equipment_combo",
            "component_equipment_id",
            "element_equipment_id",
        ),
        Index(
            "idx_repair_case_equipment_new_component_id",
            "new_component_equipment_id",
        ),
        Index("idx_repair_case_equipment_supplier_id", "supplier_id"),
        Index("idx_repair_case_equipment_new_supplier_id", "new_supplier_id"),
        Index(
            "idx_repair_case_legacy_lookup",
            "fault_date",
            "locomotive_number",
            "mileage",
            "component_equipment_id",
            "malfunction_id",
            postgresql_where=text("passport_selection_key IS NULL"),
        ),
        Index(
            "idx_unique_repair_case_positions",
            "fault_date",
            "passport_id",
            "mileage",
            "malfunction_id",
            "passport_selection_key",
            unique=True,
            postgresql_nulls_not_distinct=True,
            postgresql_where=text("passport_selection_key IS NOT NULL"),
        ),
    )

    created_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    created_by_name: Mapped[str | None] = mapped_column(Text)
    last_edited_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    last_edited_by_name: Mapped[str | None] = mapped_column(Text)
    last_edited_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    edit_team_id: Mapped[int | None] = mapped_column(
        ForeignKey("case_edit_teams.id", ondelete="RESTRICT"), index=True
    )
    revision: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    passport_selection_key: Mapped[str | None] = mapped_column(String(64))

    direction: Mapped[str] = mapped_column(
        String(10), nullable=False, default="loco", server_default="loco", index=True
    )

    # Основные поля
    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    date_recorded: Mapped[datetime] = mapped_column(
        TIMESTAMP(timezone=True), nullable=False
    )
    fault_date: Mapped[date] = mapped_column(Date, nullable=False)
    section_mask: Mapped[int | None] = mapped_column(Integer, nullable=True)
    locomotive_number: Mapped[str | None] = mapped_column(String(50))
    passport_id: Mapped[int | None] = mapped_column(
        ForeignKey("product_passports.id", ondelete="RESTRICT"), index=True
    )
    locomotive_identity_locked: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    manual_faulty_items: Mapped[list[dict] | None] = mapped_column(JSONB)
    mileage: Mapped[int | None] = mapped_column(Integer)
    component_quantity: Mapped[int] = mapped_column(Integer, server_default=text("1"))
    element_quantity: Mapped[int | None] = mapped_column(Integer)
    new_component_quantity: Mapped[int | None] = mapped_column(Integer)
    new_element_quantity: Mapped[int | None] = mapped_column(Integer)
    component_serial_number_old: Mapped[str | None] = mapped_column(Text)
    component_manufacture_date_old: Mapped[str | None] = mapped_column(Text)
    element_serial_number_old: Mapped[str | None] = mapped_column(Text)
    element_manufacture_date_old: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)
    component_serial_number_new: Mapped[str | None] = mapped_column(Text)
    component_manufacture_date_new: Mapped[str | None] = mapped_column(Text)
    element_serial_number_new: Mapped[str | None] = mapped_column(Text)
    element_manufacture_date_new: Mapped[str | None] = mapped_column(Text)

    # Внешние ключи
    regional_center_id: Mapped[int] = mapped_column(
        ForeignKey("regional_centers.id"), nullable=False
    )
    locomotive_model_id: Mapped[int | None] = mapped_column(
        ForeignKey("locomotive_models.id"), nullable=True
    )
    fault_discovered_at_id: Mapped[int] = mapped_column(
        ForeignKey("fault_discovery_places.id"), nullable=False
    )
    component_equipment_id: Mapped[int | None] = mapped_column(
        ForeignKey("loco_equipment.id"), nullable=True
    )
    element_equipment_id: Mapped[int | None] = mapped_column(
        ForeignKey("loco_equipment.id")
    )
    malfunction_id: Mapped[int] = mapped_column(
        ForeignKey("malfunctions.id"), nullable=False
    )
    new_component_equipment_id: Mapped[int | None] = mapped_column(
        ForeignKey("loco_equipment.id")
    )
    new_element_equipment_id: Mapped[int | None] = mapped_column(
        ForeignKey("loco_equipment.id")
    )
    repair_type_id: Mapped[int] = mapped_column(
        ForeignKey("repair_types.id"), nullable=False
    )
    performed_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("repair_performers.id")
    )
    equipment_owner_id: Mapped[int | None] = mapped_column(
        ForeignKey("equipment_owners.id")
    )
    destination_id: Mapped[int | None] = mapped_column(
        ForeignKey("destination_types.id")
    )
    supplier_id: Mapped[int | None] = mapped_column(ForeignKey("suppliers.id"))
    new_supplier_id: Mapped[int | None] = mapped_column(ForeignKey("suppliers.id"))

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"),
        nullable=False,
    )

    locked_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    locked_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    lock_token: Mapped[UUID | None] = mapped_column(Uuid)

    # Отношения
    regional_center: Mapped["RegionalCenter"] = relationship(
        "RegionalCenter", back_populates="repair_cases"
    )
    locomotive_model: Mapped["LocomotiveModel"] = relationship(
        "LocomotiveModel", back_populates="repair_cases"
    )
    fault_discovered_at: Mapped["FaultDiscoveryPlace"] = relationship(
        "FaultDiscoveryPlace", back_populates="repair_cases"
    )
    component_equipment: Mapped["Equipment"] = relationship(
        "Equipment",
        foreign_keys=[component_equipment_id],
        back_populates="component_repair_cases",
    )
    element_equipment: Mapped["Equipment | None"] = relationship(
        "Equipment",
        foreign_keys=[element_equipment_id],
        back_populates="element_repair_cases",
    )
    malfunction: Mapped["Malfunction"] = relationship(
        "Malfunction", back_populates="repair_cases"
    )
    new_component_equipment: Mapped["Equipment | None"] = relationship(
        "Equipment",
        foreign_keys=[new_component_equipment_id],
        back_populates="new_component_repair_cases",
    )
    new_element_equipment: Mapped["Equipment | None"] = relationship(
        "Equipment",
        foreign_keys=[new_element_equipment_id],
        back_populates="new_element_repair_cases",
    )
    repair_type: Mapped["RepairType"] = relationship(
        "RepairType", back_populates="repair_cases"
    )
    performed_by: Mapped["RepairPerformer | None"] = relationship(
        "RepairPerformer", back_populates="repair_cases"
    )
    equipment_owner: Mapped["EquipmentOwner | None"] = relationship(
        "EquipmentOwner", back_populates="repair_cases"
    )
    destination: Mapped["DestinationType | None"] = relationship(
        "DestinationType", back_populates="repair_cases"
    )
    supplier: Mapped["Supplier | None"] = relationship(
        "Supplier", foreign_keys=[supplier_id], back_populates="repair_cases"
    )
    new_supplier: Mapped["Supplier | None"] = relationship(
        "Supplier", foreign_keys=[new_supplier_id]
    )
    warranty_work: Mapped["WarrantyWork"] = relationship(
        "WarrantyWork",
        back_populates="case",
        uselist=False,
        cascade="all, delete-orphan",
    )
    waybill_doc: Mapped["WaybillDoc"] = relationship(
        "WaybillDoc",
        back_populates="case",
        uselist=False,
        cascade="all, delete-orphan",
    )
    files: Mapped[list["CaseFile"]] = relationship(
        "CaseFile", back_populates="case", cascade="all, delete-orphan"
    )
    user: Mapped["User"] = relationship("User", foreign_keys=[user_id])
    locked_by: Mapped["User | None"] = relationship("User", foreign_keys=[locked_by_id])
