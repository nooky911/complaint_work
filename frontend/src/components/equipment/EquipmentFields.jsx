import {
  formatSerialNumber,
  replacementSerialLabel,
} from "../../utils/formatters";
import { useState } from "react";

import { PassportEquipmentSelector } from "../../loco/equipment/components/PassportEquipmentFields.jsx";
import { EditableField } from "../inputs/index.jsx";
import { SECTIONS_CONFIG } from "../../constants/sections_mask";
import { REPAIR_FIELDS_LABELS } from "../../constants/labels.js";
import {
  MANUFACTURE_DATE_ERROR,
  isValidManufactureDate,
} from "../../utils/validators.js";

/** Показывает паспортный выбор или ручные поля для оборудования без паспорта */
export const EquipmentFields = ({
  mode,
  levels,
  currentData,
  updateField,
  isEditing,
  passportQuery,
  managedRoles: suppliedManagedRoles,
  wagonContexts,
}) => {
  const hasPassport =
    mode === "old" &&
    !!(currentData?.passport_id && currentData?.component_equipment_id);
  const managedRoles =
    suppliedManagedRoles ??
    (hasPassport ? passportQuery.data?.required_roles || [] : []);
  const loadingPassport =
    hasPassport && (!passportQuery.data || passportQuery.isError);
  const [rejectedDates, setRejectedDates] = useState({});

  const rId = Number(
    currentData?.repair_type?.id || currentData?.repair_type_id,
  );

  const showComponent =
    mode === "old"
      ? true
      : [1, 2].includes(rId) || (rId === 8 && !levels?.lvl4);

  const showElement =
    mode === "old"
      ? !!levels?.lvl4
      : rId === 3 || (rId === 8 && !!levels?.lvl4);

  const disableComponent = mode === "old" ? !levels?.lvl3 : false;
  const disableElement = mode === "old" ? !levels?.lvl4 : false;

  const sections = wagonContexts
    ? wagonContexts.map(({ section, section_name }) => ({ bit: section, label: section_name }))
    : SECTIONS_CONFIG.filter(({ bit }) => currentData?.section_mask & bit);
  const manualItems = currentData?.manual_faulty_items || [];

  const renderRole = (role, disabled) => {
    const old = mode === "old";
    const fields = {
      quantity: old ? `${role}_quantity` : `new_${role}_quantity`,
      serial_number: `${role}_serial_number_${mode}`,
      manufacture_date: `${role}_manufacture_date_${mode}`,
    };
    const roleItems = manualItems.filter((row) => row.role === role);
    const perSection =
      old &&
      !disabled &&
      sections.length > 0 &&
      (sections.length > 1 || roleItems.length > 0 || !currentData?.id);
    const groups = perSection ? sections : [null];
    const serialLabel =
      role === "element"
        ? REPAIR_FIELDS_LABELS.element_serial_number
        : replacementSerialLabel(old ? 2 : rId);
    const legacySerial = currentData?.[fields.serial_number];
    const legacyDate = currentData?.[fields.manufacture_date];
    const legacyQuantity = currentData?.[fields.quantity];
    const showLegacy =
      perSection &&
      currentData?.id &&
      !roleItems.length &&
      (legacySerial || legacyDate || legacyQuantity > 1);

    return (
      <div className="space-y-3">
        {showLegacy && (
          <p className="text-xs text-slate-600">
            {serialLabel} без разбивки по {wagonContexts ? "вагонам" : "секциям"}:{" "}
            {formatSerialNumber(legacySerial)}
            {legacyDate && ` · ${legacyDate}`}
            {legacyQuantity && ` · ${legacyQuantity} шт.`}
          </p>
        )}
        {groups.map((section) => {
          const row =
            section && roleItems.find((item) => item.section === section.bit);
          const key = `${role}-${section?.bit ?? mode}`;
          const value = (field) =>
            section ? row?.[field] : currentData?.[fields[field]];
          const change = (field, next) => {
            if (field === "manufacture_date") {
              const invalid = !isValidManufactureDate(next);
              setRejectedDates((previous) => ({ ...previous, [key]: invalid }));
              if (invalid) return;
            }
            if (field === "quantity") {
              next =
                next === "" || next == null
                  ? section
                    ? null
                    : ""
                  : Number(next);
            } else if (section && next === "") {
              next = null;
            }
            if (!section) {
              updateField(fields[field], next);
              return;
            }
            const nextRow = {
              section: section.bit,
              role,
              quantity: 1,
              serial_number: null,
              manufacture_date: null,
              ...row,
              [field]: next,
            };
            updateField(
              "manual_faulty_items",
              row
                ? manualItems.map((item) => (item === row ? nextRow : item))
                : [...manualItems, nextRow],
            );
          };
          return (
            <div key={key} className="space-y-1">
              {section && sections.length > 1 && (
                <p className="text-xs font-semibold text-slate-600">
                  {wagonContexts ? section.label : `Секция ${section.label}`}
                </p>
              )}
              <div className="flex gap-3">
                <div className="w-24 shrink-0">
                  <EditableField
                    label={REPAIR_FIELDS_LABELS.quantity}
                    value={section && !row ? 1 : (value("quantity") ?? "")}
                    onChange={(next) => change("quantity", next)}
                    isEditing={isEditing}
                    type="number"
                    isDisabled={disabled}
                  />
                </div>
                <div className="flex-1">
                  <EditableField
                    label={serialLabel}
                    value={value("serial_number")}
                    onChange={(next) => change("serial_number", next)}
                    isEditing={isEditing}
                    isDisabled={disabled}
                  />
                </div>
                <div className="flex-1">
                  <EditableField
                    label={REPAIR_FIELDS_LABELS.manufacture_date}
                    value={value("manufacture_date")}
                    onChange={(next) => change("manufacture_date", next)}
                    error={
                      rejectedDates[key] ||
                      !isValidManufactureDate(value("manufacture_date"))
                        ? MANUFACTURE_DATE_ERROR
                        : undefined
                    }
                    isEditing={isEditing}
                    type="text"
                    isDisabled={disabled}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  if (
    !hasPassport &&
    (!showComponent || loadingPassport || managedRoles.includes("component")) &&
    (!showElement || loadingPassport || managedRoles.includes("element"))
  )
    return null;

  return (
    <div className="space-y-3 pt-2">
      {hasPassport &&
        (currentData?.section_mask ? (
          <PassportEquipmentSelector
            data={currentData}
            updateField={updateField}
            query={passportQuery}
          />
        ) : (
          <p className="text-xs text-slate-500">
            Выберите секцию, чтобы увидеть оборудование из паспорта
          </p>
        ))}
      {showComponent &&
        !loadingPassport &&
        !managedRoles.includes("component") &&
        renderRole("component", disableComponent)}
      {showElement &&
        !loadingPassport &&
        !managedRoles.includes("element") &&
        renderRole("element", disableElement)}
    </div>
  );
};
