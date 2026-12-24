import { FilterSearchField } from "../FilterSearchField";
import {
  DatePickerField,
  MultiSelectField,
  SectionSelect,
} from "../../inputs/index";
import { REPAIR_FIELDS_LABELS, SEARCH_LABELS } from "../../../constants/labels";
import { sortRegionalCenterOptions } from "../../../utils/formatters";

export const LocomotiveBlock = ({ filters, options, updateFilter, direction = "loco" }) => {
  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <DatePickerField
          label="С даты"
          value={filters.date_from || ""}
          onChange={(v) => updateFilter("date_from", v)}
          isEditing={true}
        />
        <DatePickerField
          label="По дату"
          value={filters.date_to || ""}
          onChange={(v) => updateFilter("date_to", v)}
          isEditing={true}
        />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <MultiSelectField
          label={direction === "train" ? REPAIR_FIELDS_LABELS.train_model : REPAIR_FIELDS_LABELS.locomotive_model}
          selectedValues={filters.locomotive_model_id}
          options={options?.locomotive_models}
          onChange={(v) => updateFilter("locomotive_model_id", v)}
          placeholder={SEARCH_LABELS.all}
        />
        <FilterSearchField
          label={direction === "train" ? REPAIR_FIELDS_LABELS.train_number : REPAIR_FIELDS_LABELS.locomotive_number}
          field="locomotive_number"
          options={options?.locomotive_numbers}
          placeholder={SEARCH_LABELS.all}
        />
      </div>

      {direction === "train" ? <FilterSearchField label={REPAIR_FIELDS_LABELS.wagon} field="wagon_number" options={options?.wagons} placeholder={SEARCH_LABELS.all} /> : <SectionSelect
        label={REPAIR_FIELDS_LABELS.section}
        mask={filters.section_mask}
        onChange={(v) => updateFilter("section_mask", v)}
        isEditing={true}
      />}

      <MultiSelectField
        label={REPAIR_FIELDS_LABELS.regional_center}
        selectedValues={filters.regional_center_id}
        options={sortRegionalCenterOptions(options?.regional_centers)}
        onChange={(v) => updateFilter("regional_center_id", v)}
        placeholder="Все центры"
      />
    </>
  );
};
