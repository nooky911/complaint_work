import { FilterSearchField } from "../FilterSearchField";
import { MultiSelectField } from "../../inputs/index.jsx";
import { ACTION_LABELS, DOCUMENT_LABELS, REPAIR_FIELDS_LABELS, SEARCH_LABELS } from "../../../constants/labels";

export const TtnBlock = ({ filters, options, updateFilter }) => {
  return (
    <>
      {/* 1. ТТН замены */}
      <div className="grid grid-cols-2 gap-3">
        <FilterSearchField
          allowEmpty
          label={"ТТН о замене"}
          field="ttn_replacement"
          options={options?.ttn_replacement}
          placeholder="№"
        />
        <FilterSearchField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.ttn_replacement_date}
          field="ttn_replacement_date"
          options={options?.ttn_replacement_dates}
          placeholder={ACTION_LABELS.select}
        />
      </div>

      <div className="h-px w-full bg-slate-300/30" />

      {/* 2. ТТН с РЦ */}
      <div className="grid grid-cols-2 gap-3">
        <FilterSearchField
          allowEmpty
          label={"ТТН из РЦ"}
          field="ttn_from_rc"
          options={options?.ttn_from_rc}
          placeholder="№"
        />
        <FilterSearchField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.ttn_from_rc_date}
          field="ttn_from_rc_date"
          options={options?.ttn_from_rc_dates}
          placeholder={ACTION_LABELS.select}
        />
      </div>

      <div className="h-px w-full bg-slate-300/30" />

      {/* 3. ТТН поставщику */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <FilterSearchField
            allowEmpty
            label={"ТТН поставщику"}
            field="ttn_to_supplier"
            options={options?.ttn_to_supplier}
            placeholder="№"
          />
          <FilterSearchField
            allowEmpty
            label={DOCUMENT_LABELS.shipmentDate}
            field="ttn_to_supplier_date"
            options={options?.ttn_to_supplier_dates}
            placeholder={ACTION_LABELS.select}
          />
        </div>
        <MultiSelectField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.ttn_to_supplier_provider}
          selectedValues={filters.to_supplier_provider_id}
          options={options?.shipping_providers?.slice(0, 5)}
          onChange={(v) => updateFilter("to_supplier_provider_id", v)}
          placeholder={SEARCH_LABELS.allCarriers}
        />
      </div>

      <div className="h-px w-full bg-slate-300/30" />

      {/* 4. ТТН от поставщика */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <FilterSearchField
            allowEmpty
            label={"ТТН от поставщика"}
            field="ttn_from_supplier"
            options={options?.ttn_from_supplier}
            placeholder="№"
          />
          <FilterSearchField
            allowEmpty
            label={REPAIR_FIELDS_LABELS.ttn_from_supplier_date}
            field="ttn_from_supplier_date"
            options={options?.ttn_from_supplier_dates}
            placeholder={ACTION_LABELS.select}
          />
        </div>
        <MultiSelectField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.ttn_from_supplier_provider}
          selectedValues={filters.from_supplier_provider_id}
          options={options?.from_shipping_providers?.slice(0, 5)}
          onChange={(v) => updateFilter("from_supplier_provider_id", v)}
          placeholder={SEARCH_LABELS.allCarriers}
        />
      </div>
    </>
  );
};
