import { PassportReplacementRows } from "../../components/equipment/PassportCaseEquipment";
import { ACTION_LABELS, PASSPORT_LABELS, REPAIR_FIELDS_LABELS, SHARED_LABELS } from "../../constants/labels";
import { PassportCorrectionButton } from "../../components/productPassports/PassportCorrection";
import { formatToDB } from "../../utils/formatters";
import { PassportSelectionGroup } from "../../components/equipment/PassportSelectionGroup";
import { MultiSelectField } from "../../components/inputs/index.jsx";
import {
  EquipmentLevelSelector,
  EquipmentFields,
  EquipmentMalfunctionSelector,
} from "../../components/equipment/index.jsx";

/** Соединяет общий выбор оборудования с поездным паспортным адаптером */
export function TrainEquipmentEditor({
  form,
  equipment,
  references: r,
  validation,
  showError,
}) {
  const { data, editing, update } = form;
  const {
    selectedType,
    prettyEquipment,
    hierarchy,
    handleTrainSelection,
    leaf,
    roleNodes,
    allowedIds,
    classifierLoading,
    passportError,
    retryPassport,
    managedRoles,
    setInstances,
    levels,
  } = equipment;
  return (
    <div className="space-y-3">
      {!data.passport_id || !data.train.wagon_node_ids.length ? (
        <p className="text-xs text-slate-500">
          Выберите вагон для выбора оборудования из паспорта
        </p>
      ) : passportError ? (
        <p role="alert" className="text-xs text-red-700">
          Не удалось загрузить состав паспорта{" "}
          <button type="button" onClick={retryPassport} className="underline">
            {ACTION_LABELS.retry}
          </button>
        </p>
      ) : classifierLoading ? (
        <p className="text-xs text-slate-500">
          Загрузка оборудования выбранных вагонов…
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-3">
        <EquipmentLevelSelector
          index={0}
          label={SHARED_LABELS.equipment_type}
          value={selectedType}
          options={prettyEquipment.filter(
            (e) => e.level === 1 && allowedIds.has(e.id),
          )}
          isDisabled={classifierLoading}
          onChange={(value) =>
            hierarchy.handleLevelSelect(0, value, handleTrainSelection)
          }
        />
        {[
          [SHARED_LABELS.equipment, "equipment_id", 2],
          [REPAIR_FIELDS_LABELS.component, "component_id", 3],
          [REPAIR_FIELDS_LABELS.element, "element_id", 4],
        ].map(([label, key, level]) => (
          <EquipmentLevelSelector
            key={key}
            index={level - 1}
            label={label}
            value={data.train[key]}
            error={
              showError &&
              validation?.isDesignationMissing &&
              (level === 2 ||
                (level === 3 && [2, 3].includes(Number(data.repair_type_id))))
            }
            options={hierarchy
              .getFilteredOptions([0, 1, 3, 4][level - 1])
              .filter((item) => allowedIds.has(item.id))}
            isDisabled={classifierLoading}
            onChange={(value) =>
              hierarchy.handleLevelSelect(
                [0, 1, 3, 4][level - 1],
                value,
                handleTrainSelection,
              )
            }
          />
        ))}
      </div>
      {!!leaf &&
        !classifierLoading &&
        managedRoles.map((role) => {
          const matchingNodes = roleNodes[role];
          const selectedIds = data.train.passport_node_ids.filter((id) =>
            matchingNodes.some((node) => node.id === id),
          );
          return (
            <PassportSelectionGroup
              key={role}
              role={role}
              count={selectedIds.length}
            >
              {[...new Set(matchingNodes.map((node) => node.wagon_id))].map(
                (wagonId) => {
                  const options = matchingNodes.filter(
                    (node) => node.wagon_id === wagonId,
                  );
                  const optionIds = new Set(options.map((node) => node.id));
                  return (
                    <div key={wagonId} className="space-y-2">
                      <MultiSelectField
                        error={showError && selectedIds.length === 0}
                        label={
                          equipment.wagonNames.get(wagonId) || "Выбранный вагон"
                        }
                        selectedValues={selectedIds.filter((id) =>
                          optionIds.has(id),
                        )}
                        options={options.map((node) => ({
                          id: node.id,
                          name: `№ ${node.serial_number || "б/н"} (${node.manufacture_date || "—"})`,
                        }))}
                        onChange={(ids) =>
                          setInstances(
                            [
                              ...selectedIds.filter((id) => !optionIds.has(id)),
                              ...ids,
                            ],
                            role,
                          )
                        }
                        placeholder={PASSPORT_LABELS.selectSerialNumbers}
                        allowClear
                      />
                      {selectedIds.length === 1 && optionIds.has(selectedIds[0]) && (
                        <div className="flex justify-end">
                          <PassportCorrectionButton
                            passportId={data.passport_id}
                            nodeId={selectedIds[0]}
                            direction="train"
                            caseContext={{
                              case_id: data.id || null,
                              case_fault_date: formatToDB(data.fault_date) || null,
                              expected_case_revision: data.revision || null,
                            }}
                            onSaved={(result) => {
                              if (result.case_revision != null) {
                                update("revision", result.case_revision);
                              }
                              const selectedEquipmentId = role === "element"
                                ? data.train.element_id
                                : data.train.component_id || data.train.equipment_id;
                              const position = result.position;
                              if (!data.id && position && position.equipment_id === selectedEquipmentId) {
                                update(`${role}_serial_number_old`, position.serial_number || "б/н");
                                update(`${role}_manufacture_date_old`, position.manufacture_date_text || "—");
                              }
                            }}
                          />
                        </div>
                      )}
                    </div>
                  );
                },
              )}
            </PassportSelectionGroup>
          );
        })}
      {!classifierLoading && data.train.passport_node_ids.some(
        (id) => !equipment.matchingNodes.some((node) => node.id === id),
      ) && (
        <p role="alert" className="text-xs text-amber-800">
          {PASSPORT_LABELS.compositionChanged}
        </p>
      )}
      <EquipmentFields
        showError={showError}
        mode="old"
        managedRoles={managedRoles}
        wagonContexts={equipment.equipmentContexts}
        levels={levels}
        currentData={data}
        updateField={update}
        isEditing={editing}
      />
      <EquipmentMalfunctionSelector
        errorMalfunction={showError && validation?.isMalfunctionMissing}
        activeId={leaf}
        currentData={data}
        updateField={update}
        references={r}
      />
    </div>
  );
}

/** Показывает установленную замену на выбранном поездном уровне */
export function TrainReplacementEditor({ form, equipment }) {
  const { data, update } = form;
  const {
    replacementKey, replacementQuery, usesPassportReplacement, source, prettyEquipment, train,
  } = equipment;
  return (
    replacementKey && (
      <div className="space-y-3">
        <EquipmentLevelSelector
          index={data.repair_type_id}
          label={
            source?.level === 2
              ? SHARED_LABELS.equipment
              : source?.level === 3
                ? REPAIR_FIELDS_LABELS.component
                : REPAIR_FIELDS_LABELS.element
          }
          value={data.train[replacementKey]}
          options={prettyEquipment.filter(
            (e) =>
              source &&
              e.level === source.level &&
              e.parent_id === source.parent_id,
          )}
          onChange={(value) => train(replacementKey, value)}
        />
        {usesPassportReplacement ? (
          <PassportReplacementRows
            data={{ ...data, direction: "train" }}
            updateField={update}
            query={replacementQuery}
          />
        ) : (
          <EquipmentFields
            mode="new"
            levels={{
              lvl4: source?.level === 4 ? data.train.element_id : null,
            }}
            currentData={data}
            updateField={update}
            isEditing
          />
        )}
      </div>
    )
  );
}
