import { useTaskFilterRecipients } from "../../../hooks/api/useTasksApi";
import { CASE_NOTES_LABELS, CASE_VIEW_LABELS } from "../../../constants/labels";
import { MultiSelectField } from "../../inputs/index.jsx";

const kindOptions = [
  { id: "execution", name: "Входящие" },
  { id: "assignment", name: "Исходящие" },
  { id: "reminder", name: "Напоминания" },
];
const statusOptions = [
  { id: "active", name: "В работе" },
  { id: "overdue", name: "Просрочено" },
  { id: "review", name: CASE_NOTES_LABELS.review },
  { id: "rework", name: CASE_NOTES_LABELS.rework },
  { id: "completed", name: "Завершено" },
  { id: "terminated", name: "Прекращено" },
];
const boundary = "[data-filter-sidebar]";

export function TasksBlock({
  direction,
  restricted,
  filters,
  updateFilter,
  userId,
  taskStatusCodes,
  taskStatusError,
}) {
  const kind = filters.task_kind ?? [];
  const selectedStatuses = filters.task_status ?? [];
  const availableStatuses = statusOptions.filter(({ id }) =>
    taskStatusCodes?.includes(id),
  );
  // Уже выбранный статус можно убрать, даже если его больше нет в текущей выборке
  const shownStatuses = statusOptions.filter(
    ({ id }) => selectedStatuses.includes(id) || taskStatusCodes?.includes(id),
  );
  const showRecipient = !restricted && kind.includes("assignment");
  const {
    data: recipients,
    isPending,
    isError,
    refetch,
  } = useTaskFilterRecipients(userId, direction, showRecipient);

  return (
    <>
      {!restricted && (
        <>
          <MultiSelectField
            label="Вид задачи"
            selectedValues={filters.my_reminders ? [...kind, "reminder"] : kind}
            options={kindOptions}
            onChange={(value) => updateFilter("task_kind", value)}
            placeholder="Выберите вид задачи"
            searchable={false}
            allowClear
            overlayBoundary={boundary}
          />
          {showRecipient && (
            <>
              <MultiSelectField
                employeeOptions
                label="Кому?"
                selectedValues={filters.task_recipient_id ?? []}
                options={recipients}
                onChange={(value) => updateFilter("task_recipient_id", value)}
                placeholder={
                  isPending ? "Загрузка сотрудников…" : "Все получатели"
                }
                disabled={isPending || isError}
                allowClear
                overlayBoundary={boundary}
              />
              {isError && (
                <button
                  type="button"
                  className="text-sm text-red-700 underline"
                  onClick={() => refetch()}
                >
                  Не удалось загрузить получателей. Повторить
                </button>
              )}
            </>
          )}
          {kind.length > 0 && (
            <MultiSelectField
              label="Статус задачи"
              selectedValues={selectedStatuses}
              options={shownStatuses}
              onChange={(value) => updateFilter("task_status", value)}
              placeholder={
                taskStatusError
                  ? "Не удалось загрузить статусы"
                  : taskStatusCodes === undefined
                    ? "Загрузка статусов…"
                    : availableStatuses.length
                      ? "Любой статус"
                      : "Нет подходящих статусов"
              }
              disabled={!shownStatuses.length}
              searchable={false}
              allowClear
              overlayBoundary={boundary}
            />
          )}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-teal-200 bg-teal-50 px-3 py-1.5 text-sm font-semibold text-teal-900">
          <input
            type="checkbox"
            className="accent-teal-700"
            checked={filters.on_control === true}
            onChange={(event) =>
              updateFilter("on_control", event.target.checked ? true : null)
            }
          />
          {CASE_VIEW_LABELS.controlled}
        </label>
      </div>
    </>
  );
}
