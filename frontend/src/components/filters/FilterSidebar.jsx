import { useCasesList } from "../../hooks/api/index.jsx";
import { ACTION_LABELS } from "../../constants/labels";
import { useState } from "react";

import { useFilterSidebar } from "../../hooks/useFilterSidebar";
import { useBodyScrollLock } from "../../hooks/useBodyScrollLock";
import { INITIAL_FILTERS } from "../../constants/filters";
import { haveFiltersChanged } from "../../utils/filterUtils";
import { FilterSidebarHeader } from "./FilterSidebarHeader";
import { FilterSidebarFooter } from "./FilterSidebarFooter";
import { FilterSectionsRenderer } from "./FilterSectionsRenderer";
import { FilterSearchProvider } from "./FilterSearchField";

export const FilterSidebar = ({
  direction = "loco",
  restricted = false,
  hasCaseTarget = false,
  isOpen,
  onClose,
  appliedFilters,
  onApply,
  options,
  optionsLoading = false,
  optionsError = false,
  onRetryOptions,
}) => {
  const [filters, setFilters] = useState(() =>
    isOpen ? { ...appliedFilters } : INITIAL_FILTERS,
  );
  const [draftSource, setDraftSource] = useState(() => ({
    isOpen,
    appliedFilters,
  }));
  if (
    draftSource.isOpen !== isOpen ||
    draftSource.appliedFilters !== appliedFilters
  ) {
    setDraftSource({ isOpen, appliedFilters });
    if (isOpen) setFilters({ ...appliedFilters });
  }

  const {
    openSections,
    toggleSection,
    collapseAllSections,
    mergedOptions,
    hasErrors,
    userOptions,
    getSectionCount,
    sectionThemes,
    isDynamicLoading,
    isDynamicError,
    debouncedFilters,
    retryDynamicOptions,
    selectedLabels,
    taskStatusCodes,
    taskStatusError,
  } = useFilterSidebar(filters, options, direction, isOpen);

  const hasChanges = hasCaseTarget || haveFiltersChanged(filters, appliedFilters);
  const countEnabled = isOpen && hasChanges && debouncedFilters === filters && !hasErrors;
  const countQuery = useCasesList(debouncedFilters, "desc", 1, 1, direction, {
    enabled: countEnabled,
    subscribe: false,
  });
  const countLoading =
    isOpen &&
    hasChanges &&
    !hasErrors &&
    (debouncedFilters !== filters ||
      countQuery.isFetching ||
      countQuery.isPending);

  useBodyScrollLock(isOpen);

  const handleUpdateFilter = (key, value) => {
    const isTaskKind = key === "task_kind";
    const taskKinds = isTaskKind
      ? value.filter((kind) => kind !== "reminder")
      : [];
    setFilters((prev) => ({
      ...prev,
      [key]: isTaskKind ? taskKinds : value,
      ...((key === "user_id" || key === "my_team_only") && {
        my_responsibility: null,
      }),
      ...(isTaskKind && {
        my_reminders: value.includes("reminder") ? true : null,
      }),
      ...(isTaskKind &&
        !taskKinds.includes("assignment") && { task_recipient_id: [] }),
      ...(isTaskKind && taskKinds.length === 0 && { task_status: [] }),
    }));
  };

  const handleApply = () => {
    if (!hasChanges) return;
    collapseAllSections();
    onApply(filters);
    onClose();
  };

  const handleReset = () => {
    setFilters(INITIAL_FILTERS);
  };

  const handleClose = () => {
    collapseAllSections();
    onClose();
  };

  return (
    <>
      {/* Затемнение фона */}
      <div
        className={`fixed inset-0 z-100 bg-slate-900/40 backdrop-blur-sm transition-opacity duration-300 ${
          isOpen ? "visible opacity-100" : "invisible opacity-0"
        }`}
      />

      {/* Сайдбар */}
      <div
        data-filter-sidebar
        className={`fixed inset-y-0 left-0 z-110 w-125 transform bg-white shadow-2xl transition-transform duration-500 ease-out ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-full flex-col">
          {/* Header */}
          <FilterSidebarHeader onClose={handleClose} />

          {/* Body */}
          <div className="flex-1 space-y-3 overflow-y-auto px-6 py-3 text-slate-800">
            {/* Индикатор динамического режима */}
            {isDynamicError && (
              <div
                role="alert"
                className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700"
              >
                Не удалось обновить варианты фильтров.
                <button
                  type="button"
                  onClick={() => retryDynamicOptions()}
                  className="ml-2 font-bold underline"
                >
                  {ACTION_LABELS.retry}
                </button>
              </div>
            )}

            {optionsLoading ? (
              <div
                role="status"
                className="flex items-center gap-2 py-6 text-sm font-semibold text-slate-700"
              >
                <span
                  aria-hidden="true"
                  className="h-4 w-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent"
                />
                Загрузка фильтров...
              </div>
            ) : optionsError ? (
              <div
                role="alert"
                className="rounded-lg bg-red-50 p-3 text-sm text-red-700"
              >
                Не удалось загрузить фильтры.
                <button
                  type="button"
                  onClick={onRetryOptions}
                  className="ml-2 font-bold underline"
                >
                  {ACTION_LABELS.retry}
                </button>
              </div>
            ) : (
              <FilterSearchProvider
                direction={direction}
                restricted={restricted}
                isOpen={isOpen}
                filters={filters}
                selectedLabels={selectedLabels}
                updateFilter={handleUpdateFilter}
              >
                <FilterSectionsRenderer
                  direction={direction}
                  restricted={restricted}
                  openSections={openSections}
                  toggleSection={toggleSection}
                  getSectionCount={(keys) => getSectionCount(keys, filters)}
                  sectionThemes={sectionThemes}
                  filters={filters}
                  options={mergedOptions}
                  updateFilter={handleUpdateFilter}
                  userOptions={userOptions}
                  taskStatusCodes={taskStatusCodes}
                  taskStatusError={taskStatusError}
                />
              </FilterSearchProvider>
            )}
          </div>

          {/* Footer */}
          <FilterSidebarFooter
            onApply={handleApply}
            onReset={handleReset}
            onClose={handleClose}
            hasChanges={hasChanges}
            hasErrors={hasErrors || optionsError}
            isLoading={hasChanges && (optionsLoading || isDynamicLoading || countLoading)}
            resultCount={
              countEnabled && !countQuery.isError
                ? countQuery.data?.total
                : undefined
            }
          />
        </div>
      </div>
    </>
  );
};
