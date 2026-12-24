import { useState, useMemo } from "react";
import { useDebouncedValue } from "./useDebounce";
import { validateFilterDates } from "../utils/validators";
import { FILTER_DATE_FIELDS } from "../constants/filters";
import { useDynamicFilterOptions } from "./api/index.jsx";

export const useFilterSidebar = (filters, options, direction, isOpen) => {
  const [openSections, setOpenSections] = useState({
    locomotive: false,
    equipment: false,
    repair: false,
    status: false,
    tasks: false,
    documents: false,
    suppliers: false,
  });

  const debouncedFilters = useDebouncedValue(filters, 500);

  const activeKeysInstant = useMemo(() => {
    return Object.keys(filters).filter((key) => {
      const val = filters[key];
      if (Array.isArray(val)) return val.length > 0;
      return val !== "" && val !== null && val !== undefined && val !== 0;
    });
  }, [filters]);

  const isDynamicMode = isOpen && activeKeysInstant.some((key) => key !== "skip" && key !== "limit");
  const dynamicEnabled = isDynamicMode && debouncedFilters === filters;
  const {
    data: dynamicOptionsData,
    isError: dynamicOptionsError,
    isFetching,
    isPending,
    isSuccess,
    refetch: retryDynamicOptions,
  } = useDynamicFilterOptions(debouncedFilters, direction, dynamicEnabled);
  const isDynamicLoading = isDynamicMode && (!dynamicEnabled || isFetching || isPending);
  const isDynamicError = dynamicEnabled && dynamicOptionsError && !isFetching;
  const isDynamicReady = dynamicEnabled && isSuccess && !isFetching;
  const [lastOptions, setLastOptions] = useState({ active: false, data: undefined, value: null });
  if (lastOptions.active !== isDynamicMode || lastOptions.data !== dynamicOptionsData) {
    setLastOptions({
      active: isDynamicMode,
      data: dynamicOptionsData,
      value: isDynamicMode ? (dynamicOptionsData ?? lastOptions.value) : null,
    });
  }
  const dynamicOptions = isDynamicMode ? (dynamicOptionsData ?? lastOptions.value) : null;

  const toggleSection = (section) => {
    setOpenSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  const collapseAllSections = () => {
    setOpenSections({
      locomotive: false,
      equipment: false,
      repair: false,
      status: false,
      tasks: false,
      documents: false,
      suppliers: false,
    });
  };

  const hasErrors = validateFilterDates(filters, FILTER_DATE_FIELDS);

  const [frozenOptions, setFrozenOptions] = useState({});
  const { mergedOptions, nextFrozenOptions } = useMemo(() => {
    const mergedOptions = { ...options };
    const nextFrozenOptions = { ...frozenOptions };
    if (!isOpen) return { mergedOptions, nextFrozenOptions: {} };
    if (!options) return { mergedOptions, nextFrozenOptions };

    const optionsToFiltersMap = {
      locomotive_models: "locomotive_model_id",
      locomotive_numbers: "locomotive_number",
      regional_centers: "regional_center_id",
      equipment_types: "equipment_type_id",
      malfunction_types: "malfunction_id",
      repair_types: "repair_type_id",
      equipment_owners: "equipment_owner_id",
      performed_by: "performed_by_id",
      destinations: "destination_id",
      shipping_providers: "to_supplier_provider_id",
      from_shipping_providers: "from_supplier_provider_id",
      components: "component_equipment_id",
      elements: "element_equipment_id",
      new_components: "new_component_equipment_id",
      new_elements: "new_element_equipment_id",
      suppliers: "supplier_id",
      statuses: "status",
      ...(direction === "train" && { users: "user_id" }),
      responsible_users: "user_id",
      malfunctions: "malfunction_id",
      component_serial_numbers: "component_serial_number_old",
      element_serial_numbers: "element_serial_number_old",
      component_serial_numbers_new: "component_serial_number_new",
      element_serial_numbers_new: "element_serial_number_new",
      notification_numbers: "notification_number",
      notification_dates: "notification_date",
      notification_summaries: "notification_summary_id",
      re_notification_numbers: "re_notification_number",
      re_notification_dates: "re_notification_date",
      response_letter_numbers: "response_letter_number",
      response_letter_dates: "response_letter_date",
      response_summaries: "response_summary_id",
      claim_act_numbers: "claim_act_number",
      claim_act_dates: "claim_act_date",
      work_completion_act_numbers: "work_completion_act_number",
      work_completion_act_dates: "work_completion_act_date",
      decision_summaries: "decision_summary_id",
      research_statuses: "research_status_id",
      investigation_reasons: "investigation_reason_id",
      research_documents: "research_document",
    };

    Object.keys(options).forEach((key) => {
      const filterKey = optionsToFiltersMap[key] || key;
      const isBeingEdited = activeKeysInstant.includes(filterKey);

      const available = dynamicOptions?.[key] || options[key];
      if (isBeingEdited) {
        nextFrozenOptions[key] = frozenOptions[key] || available;
        mergedOptions[key] = nextFrozenOptions[key];
      } else {
        delete nextFrozenOptions[key];
        mergedOptions[key] = available;
      }
    });
    return { mergedOptions, nextFrozenOptions };
  }, [options, frozenOptions, dynamicOptions, activeKeysInstant, direction, isOpen]);
  const userOptions = (direction === "loco" ? mergedOptions.users : options?.users) ?? [];

  const frozenKeys = Object.keys(frozenOptions);
  if (
    Object.keys(nextFrozenOptions).length !== frozenKeys.length ||
    frozenKeys.some((key) => frozenOptions[key] !== nextFrozenOptions[key])
  ) {
    setFrozenOptions(nextFrozenOptions);
  }

  const getSectionCount = (keys, filtersToCount) => {
    if (!filtersToCount) return 0;
    return keys.reduce((count, key) => {
      const value = filtersToCount[key];
      if (
        value !== null &&
        value !== undefined &&
        value !== "" &&
        (!Array.isArray(value) || value.length > 0)
      ) {
        return count + 1;
      }
      return count;
    }, 0);
  };

  // Конфигурации тем для секций
  const sectionThemes = {
    locomotive: {
      border: "border-blue-100",
      bgGradient: "from-blue-50",
      iconBg: "bg-[#6766cc]",
      iconText: "text-[#6169ac]",
      titleText: "text-[#6169ac]",
    },
    equipment: {
      border: "border-blue-100",
      bgGradient: "from-blue-50",
      iconBg: "bg-blue-600",
      iconText: "text-blue-700",
      titleText: "text-blue-700",
    },
    repair: {
      border: "border-emerald-100",
      bgGradient: "from-emerald-50",
      iconBg: "bg-emerald-600",
      iconText: "text-emerald-700",
      titleText: "text-emerald-700",
    },
    documents: {
      border: "border-slate-200",
      bgGradient: "from-slate-50",
      iconBg: "bg-slate-600",
      iconText: "text-slate-500",
      titleText: "text-slate-700",
    },
    suppliers: {
      border: "border-violet-100",
      bgGradient: "from-violet-50",
      iconBg: "bg-violet-600",
      iconText: "text-violet-600",
      titleText: "text-violet-800",
    },
    status: {
      border: "border-rose-100",
      bgGradient: "from-rose-50",
      iconBg: "bg-rose-700",
      iconText: "text-rose-600",
      titleText: "text-rose-800",
    },
    tasks: {
      border: "border-teal-100",
      bgGradient: "from-teal-50",
      iconBg: "bg-teal-600",
      iconText: "text-teal-700",
      titleText: "text-teal-800",
    },
    ttn: {
      border: "border-amber-100",
      bgGradient: "from-amber-50",
      iconBg: "bg-amber-600",
      iconText: "text-amber-700",
      titleText: "text-amber-800",
    },
  };

  return {
    openSections,
    toggleSection,
    collapseAllSections,
    hasErrors,
    userOptions,
    getSectionCount,
    sectionThemes,
    selectedFields: activeKeysInstant,
    debouncedFilters,
    mergedOptions,
    isDynamicLoading,
    isDynamicError,
    isDynamicReady,
    retryDynamicOptions,
    selectedLabels: dynamicOptions?.selected_labels,
    taskStatusCodes: isDynamicReady ? dynamicOptionsData?.task_statuses : undefined,
    taskStatusError: isDynamicError,
  };
};
