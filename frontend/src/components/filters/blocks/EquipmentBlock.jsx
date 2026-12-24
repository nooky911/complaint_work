import { FilterSearchField } from "../FilterSearchField";
import { REPAIR_FIELDS_LABELS, SEARCH_LABELS } from "../../../constants/labels";

export const EquipmentBlock = ({ options }) => {
  return (
    <>
      <div className="grid grid-cols-2 items-end gap-3">
        <FilterSearchField
          label={REPAIR_FIELDS_LABELS.component}
          field="component_equipment_id"
          options={options?.components}
          placeholder={SEARCH_LABELS.all}
        />
        <FilterSearchField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.serial_number}
          field="component_serial_number_old"
          options={options?.component_serial_numbers}
          placeholder={SEARCH_LABELS.allNumbers}
        />
        <FilterSearchField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.element}
          field="element_equipment_id"
          options={options?.elements}
          placeholder={SEARCH_LABELS.all}
        />
        <FilterSearchField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.serial_number}
          field="element_serial_number_old"
          options={options?.element_serial_numbers}
          placeholder={SEARCH_LABELS.allNumbers}
        />
      </div>
      <FilterSearchField
        label={REPAIR_FIELDS_LABELS.malfunction}
        field="malfunction_id"
        options={options?.malfunctions}
        placeholder="Все виды"
      />
    </>
  );
};
