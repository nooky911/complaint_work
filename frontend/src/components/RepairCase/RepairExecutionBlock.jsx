import { ColorBlock } from "../shared/ColorBlock";
import { replacementSerialLabel } from "../../utils/formatters";
import { PassportInstanceSummary } from "../equipment/PassportCaseEquipment";
import { Settings } from "lucide-react";
import {
  formatSerialNumber,
  formatDate,
  formatEquipmentName,
} from "../../utils/formatters";
import { DataField } from "../inputs/DataField.jsx";
import { RepairExecutionEditor } from "./RepairExecutionEditor";
import { BLOCK_TITLES, REPAIR_FIELDS_LABELS } from "../../constants/labels";
import { Tooltip } from "../../utils/Tooltip";

export const RepairExecutionBlock = ({
  isEditing,
  currentData,
  updateField,
  references,
  allEquipment = [],
  showError,
  validation,
  equipmentAdapter,
  editor,
}) => {
  const repairTypeId = Number(
    currentData.repair_type?.id || currentData.repair_type_id,
  );
  const showComponent = repairTypeId === 1 || repairTypeId === 2;
  const showElement = repairTypeId === 3;

  const getCorrectName = (id, fallbackObject) => {
    const targetId = id || fallbackObject?.id;
    if (!targetId) return "—";

    const item = allEquipment.find((e) => e.id === Number(targetId));
    if (!item) return fallbackObject?.name || "—";

    return item.name;
  };

  return (
    <ColorBlock
      joinedHeader
      blockTitle={BLOCK_TITLES.repair_block}
      blockIcon={<Settings className="size-4" aria-hidden="true" />}
      blockColor="green"
    >
      {isEditing ? (
        <div className="space-y-4">
          {editor || (
            <RepairExecutionEditor
              equipmentAdapter={equipmentAdapter}
              currentData={currentData}
              updateField={updateField}
              references={references}
              showError={showError}
              validation={validation}
            />
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <PassportInstanceSummary
            items={currentData.replacement_items || []}
            groupLabel={currentData.direction === "train" ? REPAIR_FIELDS_LABELS.wagon : REPAIR_FIELDS_LABELS.section}
            installed
            equipmentReplacement={repairTypeId === 1}
          />
          {!!currentData.replacement_items?.length && (
            <div className="border-t-2 border-slate-300 pt-1" />
          )}
          {/* Инфо о ремонте */}
          <div className="grid grid-cols-2 gap-4">
            <DataField
              label={REPAIR_FIELDS_LABELS.repair_type}
              value={currentData.repair_type?.name}
            />
            <DataField
              label={REPAIR_FIELDS_LABELS.performed_by}
              value={currentData.performed_by?.name}
            />
          </div>

          {/* Владелец и направление */}
          <div className="grid grid-cols-2 gap-4">
            <DataField
              label={REPAIR_FIELDS_LABELS.equipment_owner}
              value={currentData.equipment_owner?.name}
            />
            <DataField
              label={REPAIR_FIELDS_LABELS.destination}
              value={currentData.destination?.name}
            />
          </div>

          {showComponent && !currentData.replacement_items?.length && (
            <div className="grid grid-cols-3 gap-4">
              <div className="col-span-1">
                <Tooltip
                  overflowOnly
                  text={formatEquipmentName(
                    getCorrectName(
                      currentData.new_component_equipment_id,
                      currentData.new_component_equipment,
                    ),
                    currentData.new_component_quantity ||
                      currentData.component_quantity,
                  )}
                >
                  <DataField
                    label={REPAIR_FIELDS_LABELS.new_component}
                    value={formatEquipmentName(
                      getCorrectName(
                        currentData.new_component_equipment_id,
                        currentData.new_component_equipment,
                      ),
                      currentData.new_component_quantity ||
                        currentData.component_quantity,
                    )}
                  />
                </Tooltip>
              </div>
              <Tooltip
                overflowOnly
                text={formatSerialNumber(
                  currentData.component_serial_number_new,
                )}
              >
                <DataField
                  label={replacementSerialLabel(repairTypeId)}
                  value={formatSerialNumber(
                    currentData.component_serial_number_new,
                  )}
                />
              </Tooltip>
              <DataField
                label={REPAIR_FIELDS_LABELS.manufacture_date}
                value={formatDate(currentData.component_manufacture_date_new)}
              />
            </div>
          )}

          {showElement && !currentData.replacement_items?.length && (
            <div className="grid grid-cols-3 gap-4">
              <div className="col-span-1">
                <Tooltip
                  overflowOnly
                  text={formatEquipmentName(
                    getCorrectName(
                      currentData.new_element_equipment_id,
                      currentData.new_element_equipment,
                    ),
                    currentData.new_element_quantity ||
                      currentData.element_quantity,
                  )}
                >
                  <DataField
                    label={REPAIR_FIELDS_LABELS.new_element}
                    value={formatEquipmentName(
                      getCorrectName(
                        currentData.new_element_equipment_id,
                        currentData.new_element_equipment,
                      ),
                      currentData.new_element_quantity ||
                        currentData.element_quantity,
                    )}
                  />
                </Tooltip>
              </div>
              <Tooltip
                overflowOnly
                text={formatSerialNumber(currentData.element_serial_number_new)}
              >
                <DataField
                  label={REPAIR_FIELDS_LABELS.element_serial_number}
                  value={formatSerialNumber(
                    currentData.element_serial_number_new,
                  )}
                />
              </Tooltip>
              <DataField
                label={REPAIR_FIELDS_LABELS.manufacture_date}
                value={formatDate(currentData.element_manufacture_date_new)}
              />
            </div>
          )}
        </div>
      )}
    </ColorBlock>
  );
};
