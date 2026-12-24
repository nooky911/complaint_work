import { MultiSelectField } from "../../inputs/index.jsx";
import { CASE_VIEW_LABELS, REPAIR_FIELDS_LABELS } from "../../../constants/labels";

export const StatusBlock = ({
  direction,
  filters,
  options,
  updateFilter,
  userOptions,
  profileOwner,
  showTeamFilter,
}) => {
  const loco = direction === "loco";
  const owners = loco ? (options?.responsible_users ?? []) : userOptions;
  const ownerOptions =
    loco &&
    profileOwner &&
    filters.user_id?.includes(profileOwner.id) &&
    !owners.some(({ id }) => id === profileOwner.id)
      ? [...owners, profileOwner]
      : owners;
  return (
    <>
      <MultiSelectField
        label={REPAIR_FIELDS_LABELS.status}
        selectedValues={filters.status}
        options={options?.statuses}
        onChange={(v) => updateFilter("status", v)}
        placeholder="Любой статус"
      />
      <MultiSelectField
        employeeOptions
        label={CASE_VIEW_LABELS.responsible}
        selectedValues={filters.user_id}
        options={ownerOptions}
        onChange={(value) => updateFilter("user_id", value)}
        placeholder="Все сотрудники"
      />
      <div className="flex flex-wrap gap-2">
        {loco && filters.my_responsibility && (
          <button
            type="button"
            className="rounded-md border border-teal-200 bg-teal-50 px-3 py-1.5 text-sm font-semibold text-teal-900"
            onClick={() => updateFilter("my_responsibility", null)}
            aria-label="Снять ограничение по зоне ответственности"
          >
            Моя зона ответственности ×
          </button>
        )}
        {showTeamFilter && (
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-teal-200 bg-teal-50 px-3 py-1.5 text-sm font-semibold text-teal-900">
            <input
              type="checkbox"
              className="accent-teal-700"
              checked={filters.my_team_only === true}
              onChange={(event) =>
                updateFilter("my_team_only", event.target.checked ? true : null)
              }
            />
            Случаи группы
          </label>
        )}
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-teal-200 bg-teal-50 px-3 py-1.5 text-sm font-semibold text-teal-900">
          <input
            type="checkbox"
            className="accent-teal-700"
            checked={filters.case_stat === "overdue"}
            onChange={(event) =>
              updateFilter("case_stat", event.target.checked ? "overdue" : "")
            }
          />
          {CASE_VIEW_LABELS.overdueOnly}
        </label>
      </div>
    </>
  );
};
