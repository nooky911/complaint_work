import { SelectField } from "../inputs/index";
import { REPAIR_FIELDS_LABELS } from "../../constants/labels";

export const RepairExecutionEditor = ({
  currentData,
  updateField,
  references,
  showError,
  validation,
  equipmentAdapter,
}) => {
  const rId = Number(
    currentData?.repair_type?.id || currentData?.repair_type_id,
  );

  const isRepairTypeDisabled = !equipmentAdapter.isSelected;

  const disabledStyles =
    "border-slate-200 text-slate-400 shadow-none pointer-events-none opacity-70";

  const repairTypePlaceholder = isRepairTypeDisabled
    ? "Выберите неисправное оборудование"
    : "Выберите тип ремонта";

  // Логика доступности полей в зависимости от типа ремонта
  const canEditExecutor = [1, 2, 3, 4, 5, 8].includes(rId);
  const canEditOwner = [1, 2, 3, 5, 8].includes(rId);
  const canEditDestination = [1, 2, 3, 8].includes(rId);

  const handleRepairTypeChange = (val) => {
    equipmentAdapter.onRepairTypeChange(val);
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label={REPAIR_FIELDS_LABELS.repair_type}
          value={rId}
          options={references?.repair_types}
          isEditing={true}
          onChange={handleRepairTypeChange}
          disabled={isRepairTypeDisabled}
          placeholder={repairTypePlaceholder}
          className={isRepairTypeDisabled ? disabledStyles : ""}
          error={
            showError &&
            (validation.isRepairTypeMissing || validation.isRepairTypeBlocked)
          }
        />

        <SelectField
          label={REPAIR_FIELDS_LABELS.performed_by}
          value={currentData?.performed_by_id}
          options={references?.performed_by}
          isEditing={true}
          disabled={!canEditExecutor}
          className={!canEditExecutor ? disabledStyles : ""}
          placeholder={"—"}
          onChange={(val) => updateField("performed_by_id", val)}
        />
      </div>

      {[5, 8].includes(rId) && !!currentData?.passport_links?.length && (
        <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
          Для этого типа ремонта состав паспорта автоматически не меняется.
        </p>
      )}
      {equipmentAdapter.replacement}

      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label={REPAIR_FIELDS_LABELS.equipment_owner}
          value={currentData?.equipment_owner_id}
          options={references?.equipment_owners}
          isEditing={true}
          disabled={!canEditOwner}
          className={!canEditOwner ? disabledStyles : ""}
          placeholder={"—"}
          onChange={(val) => updateField("equipment_owner_id", val)}
        />
        <SelectField
          label={REPAIR_FIELDS_LABELS.destination}
          value={currentData?.destination_id}
          options={references?.destinations}
          isEditing={true}
          disabled={!canEditDestination}
          className={!canEditDestination ? disabledStyles : ""}
          placeholder={"—"}
          onChange={(val) => updateField("destination_id", val)}
        />
      </div>
    </div>
  );
};
