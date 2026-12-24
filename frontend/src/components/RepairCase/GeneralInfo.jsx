import { ColorBlock } from "../shared/ColorBlock";
import { useState } from "react";
import { Train } from "lucide-react";
import {
  formatDate,
  formatSectionMask,
  getText,
  sortRegionalCenterOptions,
} from "../../utils/formatters";
import {
  DataField,
  SelectField,
  SectionSelect,
  DatePickerField,
  EditableField,
  SearchableSelect,
} from "../inputs/index.jsx";
import {
  BLOCK_TITLES,
  FORM_HINT_LABELS,
  REPAIR_FIELDS_LABELS,
} from "../../constants/labels";
import { useLocomotiveNumbers } from "../../hooks/api/useReferencesApi";
import { useDebouncedValue } from "../../hooks/useDebounce";

export const GeneralInfo = ({
  isEditing,
  currentData,
  repairCase,
  updateField,
  references,
  validation,
  showError,
  identityFields,
  title = BLOCK_TITLES.locomotive_block,
}) => {
  const [numberSearch, setNumberSearch] = useState("");
  const debouncedSearch = useDebouncedValue(numberSearch, 300);
  const identityLocked = !!currentData?.locomotive_identity_locked;
  const numbers = useLocomotiveNumbers(
    currentData?.locomotive_model_id,
    debouncedSearch,
    isEditing && !identityLocked && !identityFields,
  );
  const searchPending = numberSearch !== debouncedSearch;
  const numberOptions = (searchPending ? [] : numbers.data || []).map(
    (item) => ({
      ...item,
      id: item.locomotive_number,
      name: item.locomotive_number,
    }),
  );
  if (
    currentData?.locomotive_number &&
    !numberOptions.some((item) => item.id === currentData.locomotive_number)
  ) {
    numberOptions.push({
      id: currentData.locomotive_number,
      name: currentData.locomotive_number,
      passport_id: currentData.passport_id ?? null,
      section_mask: validation?.availableSectionMask || 0,
    });
  }
  const clearNumber = (search) => {
    setNumberSearch(search);
    updateField("locomotive_number", "", {
      passport_id: null,
      section_mask: null,
    });
  };
  const selectNumber = (value) => {
    const choice = numberOptions.find((item) => item.id === value);
    setNumberSearch("");
    updateField("locomotive_number", value || "", {
      passport_id: choice?.passport_id ?? null,
      section_mask:
        (currentData?.section_mask || 0) & (choice?.section_mask || 0) || null,
    });
  };
  return (
    <ColorBlock
      joinedHeader
      blockTitle={title}
      blockIcon={<Train className="size-4" aria-hidden="true" />}
      blockColor="blue"
      contentClassName="border-slate-200 bg-slate-200/60 p-3"
    >
      <div className="space-y-0.5">
        {/* Ряд 1: Дата */}
        <div className="grid grid-cols-3 gap-4">
          {isEditing ? (
            <DatePickerField
              label={REPAIR_FIELDS_LABELS.fault_date}
              value={currentData?.fault_date}
              isEditing={true}
              onChange={(value) => updateField("fault_date", value)}
              error={
                showError &&
                (validation?.isFaultDateMissing ||
                  validation?.isFaultDateInvalid)
              }
            />
          ) : (
            <DataField
              label={REPAIR_FIELDS_LABELS.fault_date}
              value={formatDate(repairCase.fault_date)}
            />
          )}
        </div>

        {/* Ряд 2: Модель, Номер, Секция */}
        <div className="grid grid-cols-3 gap-4 pt-2">
          {identityFields ||
            (isEditing ? (
              <>
                <SelectField
                  label={REPAIR_FIELDS_LABELS.locomotive_model}
                  value={currentData?.locomotive_model_id}
                  options={references?.locomotive_models}
                  isEditing={true}
                  onChange={(value) => {
                    setNumberSearch("");
                    updateField("locomotive_model_id", value, {
                      locomotive_number: "",
                      passport_id: null,
                      section_mask: null,
                    });
                  }}
                  disabled={identityLocked}
                  className="col-span-1"
                  error={showError && validation?.isLocoModelMissing}
                />
                <SearchableSelect
                  label={REPAIR_FIELDS_LABELS.locomotive_number}
                  value={currentData?.locomotive_number}
                  options={numberOptions}
                  onChange={selectNumber}
                  onSearchChange={clearNumber}
                  onOpen={() => setNumberSearch("")}
                  isDisabled={
                    identityLocked || !currentData?.locomotive_model_id
                  }
                  placeholder={
                    currentData?.locomotive_model_id
                      ? FORM_HINT_LABELS.selectVehicleNumber
                      : FORM_HINT_LABELS.selectModelFirst
                  }
                  isLoading={numbers.isFetching || searchPending}
                  loadError={numbers.isError}
                  onRetry={numbers.refetch}
                  error={
                    showError &&
                    (validation?.isLocoNumberMissing ||
                      validation?.isLocoNumberInvalid)
                  }
                  className="col-span-1"
                />
                <SectionSelect
                  label={REPAIR_FIELDS_LABELS.section}
                  isEditing={true}
                  mask={currentData?.section_mask}
                  onChange={(value) => updateField("section_mask", value)}
                  isDisabled={
                    identityLocked ||
                    !currentData?.locomotive_number ||
                    !validation?.availableSectionMask
                  }
                  availableMask={validation?.availableSectionMask || 0}
                  error={
                    showError &&
                    (validation?.isSectionMissing ||
                      validation?.isSectionInvalid)
                  }
                  className="col-span-1"
                />
              </>
            ) : (
              <>
                <DataField
                  label={REPAIR_FIELDS_LABELS.locomotive_model}
                  value={getText(repairCase.locomotive_model)}
                />
                <DataField
                  label={REPAIR_FIELDS_LABELS.locomotive_number}
                  value={repairCase.locomotive_number}
                />
                <DataField
                  label={REPAIR_FIELDS_LABELS.section}
                  value={formatSectionMask(repairCase.section_mask)}
                />
              </>
            ))}
        </div>

        {/* Ряд 3: РЦ, Пробег, Выявлено при */}
        <div className="grid grid-cols-3 gap-4 pt-2">
          {isEditing ? (
            <>
              <SelectField
                label={REPAIR_FIELDS_LABELS.regional_center}
                value={currentData?.regional_center_id}
                options={sortRegionalCenterOptions(
                  references?.regional_centers,
                )}
                isEditing={true}
                onChange={(value) => updateField("regional_center_id", value)}
                className="col-span-1"
                error={showError && validation?.isRegionMissing}
              />
              <EditableField
                label={REPAIR_FIELDS_LABELS.milage}
                value={currentData?.mileage}
                isEditing={true}
                onChange={(value) => updateField("mileage", value)}
                type="integer"
                className="col-span-1"
              />
              <SelectField
                label={REPAIR_FIELDS_LABELS.fault_discovered}
                value={currentData?.fault_discovered_at_id}
                options={references?.fault_discovered_at}
                isEditing={true}
                onChange={(value) =>
                  updateField("fault_discovered_at_id", value)
                }
                className="col-span-1"
                error={showError && validation?.isDiscoveredAtMissing}
              />
            </>
          ) : (
            <>
              <DataField
                label={REPAIR_FIELDS_LABELS.regional_center}
                value={getText(repairCase.regional_center)}
              />
              <DataField
                label={REPAIR_FIELDS_LABELS.milage}
                value={
                  repairCase.mileage
                    ? `${repairCase.mileage.toLocaleString("ru-RU")} км`
                    : "—"
                }
              />
              <DataField
                label={REPAIR_FIELDS_LABELS.fault_discovered}
                value={getText(repairCase.fault_discovered_at)}
              />
            </>
          )}
        </div>
      </div>
    </ColorBlock>
  );
};
