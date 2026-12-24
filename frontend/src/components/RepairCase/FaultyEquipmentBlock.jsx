import { ColorBlock } from "../shared/ColorBlock";
import { activeSections } from "../../constants/sections_mask";
import { PassportInstanceSummary } from "../equipment/PassportCaseEquipment";
import { Package } from "lucide-react";
import {
  formatSerialNumber,
  formatDate,
  formatEquipmentName,
  getText,
} from "../../utils/formatters";
import { DataField } from "../inputs/index.jsx";
import { BLOCK_TITLES, REPAIR_FIELDS_LABELS } from "../../constants/labels";
import { Tooltip } from "../../utils/Tooltip";

export const FaultyEquipmentBlock = ({
  isEditing,
  repairCase,
  editor,
}) => {
  const displayItems = [...(repairCase.passport_links || [])];
  const sections = new Map();
  for (const item of displayItems) {
    const context = item.context || {};
    sections.set(context.section ?? context.section_name ?? "—", context);
  }
  if (repairCase.direction !== "train") {
    for (const { bit, label } of activeSections(repairCase.section_mask)) {
      sections.set(bit, { section: bit, section_name: label });
    }
  }
  for (const context of repairCase.equipment_contexts || []) {
    sections.set(context.section, context);
  }
  for (const role of ["component", "element"]) {
    if (displayItems.some((item) => item.role === role)) continue;
    const equipment = repairCase[`${role}_equipment`];
    const rows = (repairCase.manual_faulty_items || []).filter(
      (row) => row.role === role,
    );
    const legacySerial = repairCase[`${role}_serial_number_old`];
    const legacyDate = repairCase[`${role}_manufacture_date_old`];
    if (role === "element" && !equipment?.id && !legacySerial && !legacyDate)
      continue;
    const legacy = {
      quantity: repairCase[`${role}_quantity`],
      serial_number: legacySerial,
      manufacture_date: legacyDate,
    };
    let contexts;
    if (rows.length) {
      contexts = rows.map((row) => [sections.get(row.section), row]);
    } else if (sections.size <= 1) {
      contexts = [...sections.values()].map((context) => [context, legacy]);
    } else {
      const label =
        repairCase.direction === "train" ? "Не указан" : "Не указана";
      contexts = [[{ section_name: label }, legacy]];
    }
    for (const [context, row] of contexts) {
      if (!context) continue;
      displayItems.push({
        role,
        node_id: `manual-${role}-${context.section ?? "common"}`,
        context,
        state: {
          equipment_name: formatEquipmentName(equipment?.name, row.quantity),
          serial_number: row.serial_number,
          manufacture_date_text: formatDate(row.manufacture_date),
        },
      });
    }
  }
  return (
    <ColorBlock
      joinedHeader
      blockTitle={BLOCK_TITLES.equipment_block}
      blockIcon={<Package className="size-4" aria-hidden="true" />}
      blockColor="blue"
    >
      {isEditing ? (
        <div className="space-y-2">
          {editor}
        </div>
      ) : (
        <div className="space-y-3">
          <PassportInstanceSummary
            items={displayItems}
            groupLabel={repairCase.direction === "train" ? REPAIR_FIELDS_LABELS.wagon : REPAIR_FIELDS_LABELS.section}
          />
          {!displayItems.length && (
            <div className="grid grid-cols-3 gap-4">
              <Tooltip
                overflowOnly
                text={formatEquipmentName(
                  repairCase.component_equipment?.name,
                  repairCase.component_quantity,
                )}
              >
                <DataField
                  label={REPAIR_FIELDS_LABELS.component}
                  value={formatEquipmentName(
                    repairCase.component_equipment?.name,
                    repairCase.component_quantity,
                  )}
                />
              </Tooltip>

              <Tooltip
                overflowOnly
                text={formatSerialNumber(
                  repairCase.component_serial_number_old,
                )}
              >
                <DataField
                  label={REPAIR_FIELDS_LABELS.component_serial_number}
                  value={formatSerialNumber(
                    repairCase.component_serial_number_old,
                  )}
                />
              </Tooltip>
              <DataField
                label={REPAIR_FIELDS_LABELS.manufacture_date}
                value={formatDate(repairCase.component_manufacture_date_old)}
              />
            </div>
          )}

          {!displayItems.length &&
          (repairCase.element_equipment?.id ||
            repairCase.element_serial_number_old ||
            repairCase.element_manufacture_date_old) ? (
            <div className="grid grid-cols-3 gap-4">
              <div className="col-span-1">
                <Tooltip
                  overflowOnly
                  text={repairCase.element_equipment?.name?.replace(/_/g, " ")}
                >
                  <DataField
                    label={REPAIR_FIELDS_LABELS.element}
                    value={`${repairCase.element_equipment?.name?.replace(/_/g, " ") || "—"}${
                      repairCase.element_quantity > 1
                        ? ` (${repairCase.element_quantity} шт.)`
                        : ""
                    }`}
                  />
                </Tooltip>
              </div>
              <Tooltip
                overflowOnly
                text={formatSerialNumber(repairCase.element_serial_number_old)}
              >
                <DataField
                  label={REPAIR_FIELDS_LABELS.element_serial_number}
                  value={formatSerialNumber(
                    repairCase.element_serial_number_old,
                  )}
                />
              </Tooltip>
              <DataField
                label={REPAIR_FIELDS_LABELS.manufacture_date}
                value={formatDate(repairCase.element_manufacture_date_old)}
              />
            </div>
          ) : null}

          <Tooltip text={getText(repairCase.malfunction)}>
            <DataField
              label={REPAIR_FIELDS_LABELS.malfunction}
              value={getText(repairCase.malfunction)}
            />
          </Tooltip>

          {repairCase.notes && (
            <DataField
              label={REPAIR_FIELDS_LABELS.note}
              value={repairCase.notes}
              fullWidth={true}
              isTextArea={true}
            />
          )}
        </div>
      )}
    </ColorBlock>
  );
};
