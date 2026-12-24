import { formatFullName } from "../../utils/formatters";
import { nextBusinessDate } from "../../utils/businessDate";
import { shakeInvalidFields } from "../../utils/fieldValidationFeedback";
import {
  ACTION_LABELS,
  CASE_NOTES_LABELS,
  FEEDBACK_LABELS,
  FORM_HINT_LABELS,
} from "../../constants/labels";
import { ArrowLeft, Bell, Plus, X, Users } from "lucide-react";
import { DatePickerField, MultiSelectField } from "../inputs/index.jsx";
import { AutoResizingTextarea } from "../Components";

export function NewTaskForm({
  kind,
  editor,
  recipientQuery,
  disabled,
  user,
  onCreated,
  onSubmit,
  onBack,
  caseCount = 1,
}) {
  const personal = kind === "reminder";
  const {
    taskDraft,
    hasFieldError,
    setTaskDraft,
    clearNewTaskDraft,
    stageNewTask,
    prepareTask,
    canStageNewTask,
  } = editor;
  const {
    data: recipients,
    editingGroup = [],
    observerOptions,
    isPending,
    isError,
  } = recipientQuery;
  const draft = taskDraft[kind];
  const selectedRecipients = draft?.recipient_ids ?? [];
  const availableGroupMembers = editingGroup.filter(({ id }) =>
    id !== user?.id &&
    !selectedRecipients.includes(id) &&
    recipients?.some((recipient) => recipient.id === id),
  );
  const showGroupNote = availableGroupMembers.length > 0 &&
    editingGroup.some(({ id }) => selectedRecipients.includes(id));
  const update = (patch) => setTaskDraft(kind, { ...draft, ...patch });

  return (
    <div
      data-task-create-form
      className={onBack
        ? "space-y-4"
        : "mx-2 -mt-3 space-y-2 rounded-b-lg border-x border-b border-slate-200 bg-slate-200/60 p-3 shadow-sm sm:mx-4"}
    >
      {!personal && !onBack && (
        <h3 className="text-sm font-semibold text-slate-700">*Новая задача</h3>
      )}
      <div
        className={`grid items-start gap-x-3 gap-y-2 ${personal ? "sm:grid-cols-[10rem_minmax(0,1fr)]" : "sm:grid-cols-2"}`}
      >
        {!personal && (
          <div className="min-w-0">
            <MultiSelectField
              employeeOptions
              label={
                <>
                  Кому?
                  {showGroupNote && <span aria-hidden="true">*</span>}
                </>
              }
              ariaLabel="Кому?"
              error={hasFieldError(kind, "recipient_ids")}
              overlayBoundary="[data-case-window]"
              options={recipients ?? []}
              selectedValues={draft?.recipient_ids ?? []}
              disabled={disabled || isPending || isError}
              onChange={(values) =>
                update({
                  recipient_ids: values,
                  observer_ids: (draft?.observer_ids ?? []).filter(
                    (id) => !values.includes(id),
                  ),
                })
              }
              placeholder={
                isPending
                  ? FEEDBACK_LABELS.loading
                  : FORM_HINT_LABELS.selectEmployees
              }
            />
            {isError && (
              <p role="alert" className="text-sm text-red-600">
                Не удалось загрузить сотрудников
              </p>
            )}
          </div>
        )}
        {!personal && (
          <MultiSelectField
            employeeOptions
            label={
              <span className="flex items-center gap-1">
                <Users size={14} aria-hidden="true" />
                Копия:
              </span>
            }
            ariaLabel="Копия"
            placeholder="Укажите наблюдателей..."
            overlayBoundary="[data-case-window]"
            options={observerOptions.filter(
              ({ id }) => !(draft?.recipient_ids ?? []).includes(id),
            )}
            selectedValues={draft?.observer_ids ?? []}
            disabled={disabled || isPending || isError}
            onChange={(observer_ids) => update({ observer_ids })}
          />
        )}
        {!personal && showGroupNote && (
          <p className="px-1 text-xs leading-normal text-slate-700 sm:col-span-2">
            <span className="font-medium" aria-hidden="true">*</span>
            <span className="font-medium">Примечание:</span>{" "}
            {caseCount > 1 ? "для выбранных случаев" : "для этого случая"} включено совместное редактирование. Участники группы:{" "}
            {availableGroupMembers.map(({ name }) => formatFullName(name)).join(", ").replace(/\.$/, "")}.
            Чтобы задачу могли выполнить и другие участники группы, выберите их
            в поле «Кому?».
          </p>
        )}
        <div className="contents sm:flex sm:min-w-0 sm:flex-col sm:gap-3">
          <div className="min-w-0">
            <div className="max-w-40">
              <DatePickerField
                label={
                  personal
                    ? CASE_NOTES_LABELS.reminderDate
                    : CASE_NOTES_LABELS.deadline
                }
                value={draft?.reminder_date ?? ""}
                error={hasFieldError(kind, "reminder_date")}
                isEditing
                isDisabled={disabled}
                allowFuture
                minDate={personal ? nextBusinessDate() : undefined}
                onChange={(reminder_date) => update({ reminder_date })}
              />
            </div>
            {!personal && (
              <p className="mt-1 ml-1 text-xs text-slate-600">
                Исполнить до указанной даты включительно.
              </p>
            )}
          </div>
        </div>
        {personal && (
          <div className="flex items-start gap-2 self-end rounded-lg border border-blue-200 bg-blue-50 px-3 text-sm text-slate-700">
            <Bell
              size={17}
              className="mt-0.5 shrink-0 text-blue-700"
              aria-hidden="true"
            />
            <p>
              <strong className="block text-blue-900">
                После прочтения напоминание удалится через 3 дня
              </strong>
              До удаления, в уже прочитанном напоминании, можно изменить текст
              или перенести дату. Перенос даты запланирует напоминание заново.
            </p>
          </div>
        )}
      </div>
      <div>
        <AutoResizingTextarea
          label={
            personal
              ? CASE_NOTES_LABELS.reminderText
              : CASE_NOTES_LABELS.taskText
          }
          value={draft?.message ?? ""}
          error={hasFieldError(kind, "message")}
          placeholder="Например, заполнить номер оборудования"
          isDisabled={disabled}
          maxLength={2000}
          onChange={(message) => update({ message })}
        />
      </div>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          className="flex items-center gap-2 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 disabled:opacity-50"
          disabled={disabled}
          onClick={onBack ?? (() => clearNewTaskDraft(kind))}
        >
          {onBack ? (
            <><ArrowLeft className="size-4" aria-hidden="true" /> {ACTION_LABELS.back}</>
          ) : (
            <><X className="size-4" aria-hidden="true" /> {ACTION_LABELS.cancel}</>
          )}
        </button>
        <button
          type="button"
          className="flex items-center gap-2 rounded-lg bg-[#245BC5] px-4 py-2 text-sm font-medium text-white shadow-md transition-all hover:bg-[#1D4CA8] active:scale-95 disabled:opacity-50"
          disabled={
            disabled ||
            !user?.id ||
            (!personal && (isPending || isError)) ||
            !canStageNewTask(kind)
          }
          onClick={(event) => {
            shakeInvalidFields(
              event.currentTarget.closest("[data-task-create-form]"),
            );
            if (onSubmit) {
              const task = prepareTask(kind);
              if (task) onSubmit(task);
              return;
            }
            const requestId = stageNewTask(kind, user.id);
            if (requestId) onCreated(requestId);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {ACTION_LABELS.create}
        </button>
      </div>
    </div>
  );
}
