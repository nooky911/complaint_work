import { FilterSearchField } from "../FilterSearchField";
import { MultiSelectField } from "../../inputs/index.jsx";
import { REPAIR_FIELDS_LABELS, SEARCH_LABELS } from "../../../constants/labels";

export const RepairBlock = ({ filters, options, updateFilter }) => {
  return (
    <>
      {/* Секция нового оборудования */}
      <div className="grid grid-cols-2 items-end gap-3">
        <FilterSearchField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.new_component}
          field="new_component_equipment_id"
          options={options?.new_components}
          placeholder="Все компоненты"
        />
        <FilterSearchField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.serial_number}
          field="component_serial_number_new"
          options={options?.component_serial_numbers_new}
          placeholder={SEARCH_LABELS.allNumbers}
        />
        <FilterSearchField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.new_element}
          field="new_element_equipment_id"
          options={options?.new_elements}
          placeholder="Все элементы"
        />
        <FilterSearchField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.serial_number}
          field="element_serial_number_new"
          options={options?.element_serial_numbers_new}
          placeholder={SEARCH_LABELS.allNumbers}
        />
      </div>

      {/* Разделитель */}
      <div className="h-px w-full bg-slate-300/30" />

      {/* Секция деталей ремонта */}
      <div className="space-y-3">
        <MultiSelectField
          label={REPAIR_FIELDS_LABELS.repair_type}
          selectedValues={filters.repair_type_id}
          options={options?.repair_types}
          onChange={(v) => updateFilter("repair_type_id", v)}
          placeholder="Все виды ремонта"
        />
        <MultiSelectField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.performed_by}
          selectedValues={filters.performed_by_id}
          options={options?.performed_by}
          onChange={(v) => updateFilter("performed_by_id", v)}
          placeholder="Кем выполнен"
        />
        <MultiSelectField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.destination}
          selectedValues={filters.destination_id}
          options={options?.destinations}
          onChange={(v) => updateFilter("destination_id", v)}
          placeholder={SEARCH_LABELS.all}
        />
        <MultiSelectField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.equipment_owner}
          selectedValues={filters.equipment_owner_id}
          options={options?.equipment_owners}
          onChange={(v) => updateFilter("equipment_owner_id", v)}
          placeholder={SEARCH_LABELS.all}
        />
      </div>
    </>
  );
};
