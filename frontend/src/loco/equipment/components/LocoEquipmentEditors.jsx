import { ACTION_LABELS, REPAIR_FIELDS_LABELS } from "../../../constants/labels";
import { useMemo, useEffect, useCallback } from "react";
import { passportAllowedIds } from "../../../utils/equipmentHierarchy";

import { useEquipmentHierarchy } from "../../../hooks/useEquipmentHierarchy.js";
import { usePassportEquipment } from "../hooks/usePassportEquipment.js";
import { PassportEquipmentSelector, PassportReplacementFields } from "./PassportEquipmentFields.jsx";
import { FaultyEquipmentBlock } from "../../../components/RepairCase/FaultyEquipmentBlock";
import { RepairExecutionBlock } from "../../../components/RepairCase/RepairExecutionBlock";
import { RepairExecutionEditor } from "../../../components/RepairCase/RepairExecutionEditor";
import {
  EquipmentLevelSelector,
  EquipmentFields,
  EquipmentMalfunctionSelector,
} from "../../../components/equipment/index.jsx";

/** Выбор оборудования с учётом классификатора и состава выбранных секций */
const EquipmentHierarchyEditor = ({
  isEditing,
  currentId,
  onSelect,
  currentData,
  updateField,
  references,
  allEquipment = [],
  mode = "old",
  initialLevels = null,
  filterStrategy = "NONE",
  errorElement,
  showError,
  errorDesignation,
  errorMalfunction,
}) => {
  const passportQuery = usePassportEquipment(
    mode === "old" ? currentData : null,
  );
  const passportScope = mode === "old" && !!currentData?.passport_id;
  const showPassport = passportScope && !!currentData.component_equipment_id;
  const classifierLoading =
    passportScope &&
    (!currentData?.section_mask ||
      !passportQuery.data ||
      passportQuery.isError);
  const allowedIds = useMemo(() => {
    if (!passportScope || !passportQuery.data) return null;
    return passportAllowedIds(
      passportQuery.data.allowed_equipment_ids,
      currentData?.id ? currentId : null,
      new Map(allEquipment.map((item) => [item.id, item])),
    );
  }, [
    passportScope,
    passportQuery.data,
    currentData?.id,
    currentId,
    allEquipment,
  ]);
  const {
    levels,
    labels,
    equipmentWithLevels,
    activeId,
    handleLevelSelect,
    getFilteredOptions,
    getVisibleIndices,
  } = useEquipmentHierarchy({
    currentId,
    allEquipment,
    mode,
    initialLevels,
    currentData,
    updateField,
    isEditing,
  });

  const visibleIndices = useMemo(
    () => getVisibleIndices(filterStrategy),
    [filterStrategy, getVisibleIndices],
  );

  if (!isEditing || (mode === "new" && visibleIndices.length === 0))
    return null;

  return (
    <div
      className={
        mode === "old"
          ? "space-y-3"
          : "space-y-0"
      }
    >
      {passportScope && !currentData?.section_mask && (
        <p className="text-xs text-slate-500">
          Выберите секцию для выбора оборудования из паспорта
        </p>
      )}
      {passportScope && currentData?.section_mask && passportQuery.isError && (
        <p role="alert" className="text-xs text-red-700">
          Не удалось загрузить состав паспорта
          <button
            type="button"
            onClick={() => passportQuery.refetch()}
            className="ml-2 underline"
          >
            {ACTION_LABELS.retry}
          </button>
        </p>
      )}
      {passportScope &&
        currentData?.section_mask &&
        !passportQuery.data &&
        !passportQuery.isError && (
          <p className="text-xs text-slate-500">
            Загрузка оборудования выбранных секций…
          </p>
        )}
      <div className="grid grid-cols-1 gap-3">
        {visibleIndices.map((i) => (
          <EquipmentLevelSelector
            key={i}
            index={i}
            label={mode === "new" && i === 3 ? REPAIR_FIELDS_LABELS.component : labels[i]}
            value={levels[`lvl${i}`]}
            options={getFilteredOptions(i).filter(
              (item) => !allowedIds || allowedIds.has(item.id),
            )}
            isDisabled={equipmentWithLevels.length === 0 || classifierLoading}
            onChange={(id) => handleLevelSelect(i, id, onSelect)}
            error={i === 3 ? errorDesignation : i === 4 ? errorElement : false}
          />
        ))}
      </div>

      {mode === "old" && (
        <>
          <EquipmentFields
            mode={mode}
            managedRoles={showPassport ? passportQuery.data?.required_roles ?? [] : []}
            loadingPassport={showPassport && (!passportQuery.data || passportQuery.isError)}
            passportSelector={showPassport && (
              currentData.section_mask ? (
                <PassportEquipmentSelector
                  data={currentData}
                  updateField={updateField}
                  query={passportQuery}
                  showError={showError}
                />
              ) : (
                <p className="text-xs text-slate-500">
                  Выберите секцию, чтобы увидеть оборудование из паспорта
                </p>
              )
            )}
            showError={showError}
            levels={levels}
            currentData={currentData}
            updateField={updateField}
            isEditing={isEditing}
          />
          <EquipmentMalfunctionSelector
            activeId={activeId}
            currentData={currentData}
            updateField={updateField}
            references={references}
            errorMalfunction={errorMalfunction}
          />
        </>
      )}

      {mode === "new" && (
        <div className="mt-2 space-y-3">
          <EquipmentFields
            mode={mode}
            levels={levels}
            currentData={currentData}
            updateField={updateField}
            isEditing={isEditing}
          />
        </div>
      )}
    </div>
  );
};

/** Подключает локомотивный редактор к общему блоку неисправности */
export function LocoFaultyEquipmentBlock({
  isEditing, repairCase, currentData, updateField, references, allEquipment,
  handleEquipmentSelect, showError, validation,
}) {
  const editor = isEditing ? (
    <EquipmentHierarchyEditor
      isEditing={isEditing}
      currentId={
        currentData.element_equipment_id ||
        currentData.component_equipment_id
      }
      onSelect={handleEquipmentSelect}
      currentData={currentData}
      updateField={updateField}
      references={references}
      allEquipment={allEquipment}
      showError={showError}
      errorDesignation={showError && validation.isDesignationMissing}
      errorMalfunction={showError && validation.isMalfunctionMissing}
    />
  ) : null;
  return <FaultyEquipmentBlock isEditing={isEditing} repairCase={repairCase} editor={editor} />;
}

/** Восстанавливает выбранное оборудование и применяет локомотивные правила замены */
function LocoRepairExecutionEditor({
  isEditing, currentData, updateField, references, allEquipment, faultyHierarchy,
  showError, validation,
}) {
  const rId = Number(
    currentData?.repair_type?.id || currentData?.repair_type_id,
  );

  const usesPassportReplacement =
    [1, 2, 3].includes(rId) &&
    currentData?.passport_links?.some((x) =>
      rId === 3 ? x.role === "element" : x.role === "component" || rId === 1,
    );
  const hasLevel3 = Boolean(faultyHierarchy?.fullHierarchy?.lvl3);
  const isRepairTypeDisabled = !hasLevel3;

  // ЕДИНАЯ ФУНКЦИЯ ОЧИСТКИ ВСЕХ ЗАВИСИМЫХ ПОЛЕЙ
  const resetAllRepairFields = useCallback(() => {
    const fieldsToReset = [
      "new_component_equipment_id",
      "new_component_quantity",
      "new_element_equipment_id",
      "new_element_quantity",
      "performed_by_id",
      "equipment_owner_id",
      "destination_id",
    ];

    const stringFieldsToReset = [
      "component_serial_number_new",
      "component_manufacture_date_new",
      "element_serial_number_new",
      "element_manufacture_date_new",
    ];

    fieldsToReset.forEach((field) => updateField(field, null));
    stringFieldsToReset.forEach((field) => updateField(field, ""));
  }, [updateField]);

  // АВТОМАТИЧЕСКИЙ СБРОС
  useEffect(() => {
    if (rId !== 0 && isRepairTypeDisabled && isEditing) {
      updateField("repair_type_id", null);
      resetAllRepairFields();
    }
  }, [
    isRepairTypeDisabled,
    rId,
    isEditing,
    updateField,
    resetAllRepairFields,
  ]);

  const strategy = useMemo(() => {
    if (rId === 1) return "LEVEL_1";

    if (rId === 8) {
      return faultyHierarchy?.fullHierarchy?.lvl4 ? "LEVEL_4" : "LEVEL_3";
    }

    if (rId === 2) return "LEVEL_3";
    if (rId === 3) return "LEVEL_4";
    return "NONE";
  }, [rId, faultyHierarchy]);

  // РУЧНОЙ СБРОС
  const handleRepairTypeChange = (val) => {
    const nextId = Number(val);
    if (nextId === rId) return;

    updateField("repair_type_id", nextId, {
      replacement_items: [],
      _passport_replacement_invalid: true,
    });
    resetAllRepairFields();

    const h = faultyHierarchy?.fullHierarchy || {};

    // АВТОПОДСТАНОВКА
    if (h) {
      if (nextId === 2 || (nextId === 8 && !h.lvl4)) {
        updateField("new_component_equipment_id", h.lvl3 || h.lvl2 || h.lvl1);
        updateField("new_component_quantity", 1);
      } else if (nextId === 3 || (nextId === 8 && h.lvl4)) {
        updateField("new_component_equipment_id", h.lvl3 || h.lvl2 || h.lvl1);
        updateField("new_component_quantity", 1);
        updateField("new_element_equipment_id", h.lvl4 || null);
        updateField("new_element_quantity", 1);
      } else if (nextId === 1) {
        updateField("new_component_equipment_id", h.lvl1 || h.lvl0);
        updateField("new_component_quantity", 1);
      }
    }
  };

  const replacement = usesPassportReplacement ? (
    <PassportReplacementFields
      data={currentData}
      updateField={updateField}
    />
  ) : strategy !== "NONE" && (
    <EquipmentHierarchyEditor
      isEditing={isEditing}
      mode="new"
      currentId={
        strategy === "LEVEL_4"
          ? currentData?.new_element_equipment_id || null
          : currentData?.new_component_equipment_id || null
      }
      allEquipment={allEquipment}
      references={references}
      currentData={currentData}
      updateField={updateField}
      filterStrategy={strategy}
      initialLevels={faultyHierarchy?.fullHierarchy}
      onSelect={(data) => {
        if (data.component) {
          updateField("new_component_equipment_id", data.component);
        }
        updateField("new_element_equipment_id", data.element || null);
      }}
      showError={showError}
      errorDesignation={showError && validation.isNewComponentMissing}
      errorElement={showError && validation.isNewElementMissing}
    />
  );
  return (
    <RepairExecutionEditor
      currentData={currentData}
      updateField={updateField}
      references={references}
      showError={showError}
      validation={validation}
      equipmentAdapter={{
        isSelected: hasLevel3,
        onRepairTypeChange: handleRepairTypeChange,
        replacement,
      }}
    />
  );
}

/** Общий вид блока ремонта с локомотивной логикой редактирования */
export function LocoRepairExecutionBlock(props) {
  return (
    <RepairExecutionBlock
      isEditing={props.isEditing}
      currentData={props.currentData}
      allEquipment={props.allEquipment}
      editor={<LocoRepairExecutionEditor {...props} />}
    />
  );
}
