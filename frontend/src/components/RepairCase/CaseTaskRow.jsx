import { AnimatedCollapse } from "../common/AnimatedCollapse";
import { TaskHistoryTimeline, TaskPersonBadge } from "./TaskHistoryTimeline";
import { getTaskHistoryEvents, taskHistoryLabels } from "./taskHistory";
import { nextBusinessDate } from "../../utils/businessDate";
import { Ban, Trash2, Users } from "lucide-react";
import {
  REPAIR_FIELDS_LABELS,
  ACTION_LABELS,
  CASE_NOTES_LABELS,
  FORM_HINT_LABELS,
} from "../../constants/labels";
import { calendarDaysBetween } from "../../utils/businessDate";
import {
  formatBusinessDateTime,
  formatDate,
  formatTaskNumber,
} from "../../utils/formatters";
import { taskEditKey } from "../../hooks/useCaseNotesEdit";
import { getCaseTaskType } from "../../hooks/api/useTasksApi";
import { useState } from "react";
import { TaskStatusBadge, TaskTypeBadge, TaskTypeOutline } from "../tasks/TaskBadges";
import {
  CheckCircle,
  ChevronDown,
  CircleAlert,
  ClipboardCheck,
  RotateCcw,
  X,
} from "lucide-react";
import {
  DataField,
  DatePickerField,
  MultiSelectField,
} from "../inputs/index.jsx";
import { AutoResizingTextarea } from "../Components";

const neutralDeadlineBadge = "border-slate-300 bg-white text-slate-900";

function deadlineBadge(date, today) {
  const daysLeft = date ? calendarDaysBetween(today, date) : Infinity;
  if (daysLeft < 0) return "border-red-700 bg-red-600 text-white";
  if (daysLeft <= 1) return "border-yellow-600 bg-yellow-400 text-slate-900";
  return neutralDeadlineBadge;
}

const taskHeading =
  "text-xs leading-4 font-bold tracking-wider text-slate-500 uppercase antialiased";

function TaskHistory({ entry, today, taskPhotoUrl, scrollWithinCase, muted }) {
  const [open, setOpen] = useState(!muted);
  const events = getTaskHistoryEvents(entry);
  if (!events.length) return null;
  return (
    <div className="mt-1.5">
      <button
        type="button"
        aria-expanded={open}
        className="group/history flex w-full items-center gap-2 rounded text-slate-600 focus-visible:outline-2 focus-visible:outline-blue-500"
        onClick={(event) => {
          const button = event.currentTarget;
          setOpen(!open);
          if (!open) {
            const delay = window.matchMedia("(prefers-reduced-motion: reduce)")
              .matches
              ? 0
              : 180;
            window.setTimeout(() => {
              if (
                button.isConnected &&
                button.getAttribute("aria-expanded") === "true"
              ) {
                scrollWithinCase(button.parentElement, button);
              }
            }, delay);
          }
        }}
      >
        <span aria-hidden="true" className="h-0.5 flex-1 bg-slate-300" />
        <span className="flex shrink-0 items-center gap-1.5">
          <span className="shrink-0 text-sm">История исполнения</span>
          <span
            className={`grid size-5 shrink-0 place-items-center rounded-full border border-slate-300 ${muted ? "bg-slate-50" : "bg-white"} transition-colors group-hover/history:bg-slate-200`}
          >
            <ChevronDown
              size={12}
              aria-hidden="true"
              className={`motion-safe:transition-transform ${open ? "rotate-180" : ""}`}
            />
          </span>
        </span>
        <span aria-hidden="true" className="h-0.5 flex-1 bg-slate-300" />
      </button>
      <AnimatedCollapse open={open}>
        <div className="pt-2">
          <TaskHistoryTimeline
            entry={entry}
            events={events}
            today={today}
            taskPhotoUrl={taskPhotoUrl}
            muted={muted}
          />
        </div>
      </AnimatedCollapse>
    </div>
  );
}

function TaskActions({
  entry,
  actionTaskId,
  canReview,
  canTerminate,
  editor,
  editKey,
  disabled,
  claim,
}) {
  const { review_state, revision } = entry;
  const { changingClaim, changeClaim, setClaimError } = claim;
  const {
    taskEdits,
    completionDrafts,
    hasFieldError,
    cancelTaskCompletion: onCancelCompletion,
    stageTaskCompletion: onStageCompletion,
  } = editor;
  const completionDraft = completionDrafts[actionTaskId];
  const actions = canReview
    ? [
        [
          "return",
          CASE_NOTES_LABELS.sendBack,
          RotateCcw,
          "bg-amber-500 text-slate-950 hover:bg-amber-600",
        ],
        [
          "accept",
          CASE_NOTES_LABELS.accept,
          CheckCircle,
          "bg-green-600 text-white hover:bg-green-700",
        ],
      ]
    : canTerminate
      ? []
      : [
          [
            "submit",
            "Исполнить",
            CheckCircle,
            "bg-green-600 text-white hover:bg-green-700",
          ],
        ];
  if (canTerminate) {
    actions.push([
      "terminate",
      "Прекратить",
      Ban,
      "bg-red-50 text-red-700 hover:bg-red-100",
    ]);
  }
  return (
    <div className="mt-3 space-y-1.5 border-t border-slate-200 pt-2">
      <div className="flex justify-end gap-2">
        {completionDraft && (
          <button
            type="button"
            className="flex items-center gap-2 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition-colors enabled:hover:border-red-300 enabled:hover:bg-red-50 enabled:hover:text-red-700 disabled:opacity-50"
            disabled={disabled || changingClaim}
            onClick={() =>
              completionDraft.action !== "submit" || review_state === "rework"
                ? onCancelCompletion(actionTaskId)
                : changeClaim(actionTaskId, true)
            }
          >
            <X className="h-4 w-4" aria-hidden="true" /> {ACTION_LABELS.cancel}
          </button>
        )}
        {actions
          .filter(
            ([action]) => !completionDraft || completionDraft.action === action,
          )
          .map(([action, label, Icon, style]) => (
            <button
              type="button"
              key={action}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium shadow-md ${completionDraft && !completionDraft.expired ? "bg-slate-200 text-slate-500" : style}`}
              disabled={
                disabled ||
                changingClaim ||
                (!!completionDraft && !completionDraft.expired)
              }
              onClick={() => {
                if (taskEdits[editKey]) {
                  setClaimError("Сначала сохраните изменения этой задачи");
                } else if (action === "submit" && review_state !== "rework") {
                  changeClaim(actionTaskId, false, revision);
                } else {
                  onStageCompletion(
                    actionTaskId,
                    completionDraft?.message ?? "",
                    action,
                    revision,
                  );
                }
              }}
            >
              <Icon size={16} aria-hidden="true" />
              {label}
            </button>
          ))}
      </div>
      {completionDraft?.expired && (
        <p role="alert" className="text-sm text-red-700">
          Комментарий не будет отправлен. Выберите действие повторно, чтобы
          применить его.
        </p>
      )}
      {completionDraft && (
        <AutoResizingTextarea
          label={
            completionDraft.action === "terminate"
              ? "Причина прекращения"
              : taskHistoryLabels[completionDraft.action]
          }
          value={completionDraft.message}
          error={hasFieldError(actionTaskId, "message")}
          placeholder={
            completionDraft.action === "submit"
              ? "Опишите, что выполнено"
              : "Введите комментарий"
          }
          isDisabled={disabled || changingClaim}
          maxLength={2000}
          onChange={(value) =>
            onStageCompletion(actionTaskId, value, completionDraft.action)
          }
        />
      )}
    </div>
  );
}

function TaskPeople({
  entry,
  user,
  taskPhotoUrl,
  activeDraft,
  recipientQuery,
  performer,
  editKey,
  editor,
  disabled,
  muted,
}) {
  const {
    author_name,
    author_photo_user_id,
    edit_author_id,
    recipients: assignedRecipients = [],
    claimed,
  } = entry;
  const { data: recipients, isPending, isError } = recipientQuery;
  const { stageTaskEdit: onStageEdit, hasFieldError } = editor;
  const editOptions = [
    ...(recipients ?? []).filter(({ id }) => id !== edit_author_id),
    ...(user?.role === "superadmin" &&
    edit_author_id !== user.id &&
    user.full_name &&
    !recipients?.some(({ id }) => id === user.id)
      ? [{ id: user.id, name: user.full_name }]
      : []),
    ...assignedRecipients
      .filter(
        ({ id }) =>
          id != null &&
          id !== edit_author_id &&
          id !== user?.id &&
          activeDraft?.recipient_ids.includes(id) &&
          !recipients?.some((option) => option.id === id),
      )
      .map(({ id, name }) => ({
        id,
        name,
        note: isPending ? undefined : "(недоступен)",
      })),
  ];
  return (
    <dl className="grid min-w-0 gap-3 text-sm sm:contents">
      <div className="grid w-fit max-w-full min-w-0 justify-self-start text-left sm:col-start-3">
        <dt className="justify-self-center text-xs leading-4 font-bold tracking-wider text-slate-500 uppercase antialiased">
          Создал
        </dt>
        <dd className="mt-1 flex w-full min-w-0 justify-start wrap-anywhere text-slate-900">
          <TaskPersonBadge
            mediumWeight
            muted={muted}
            name={author_name}
            userId={author_photo_user_id ?? edit_author_id}
            photoUrl={taskPhotoUrl(author_photo_user_id ?? edit_author_id)}
          />
        </dd>
      </div>
      {activeDraft ? (
        <div className="min-w-0 sm:col-start-5 sm:pl-2">
          <dt className="mb-1 pl-[calc(0.875rem+2px)] text-xs leading-4 font-bold tracking-wider text-slate-500 uppercase antialiased">
            {CASE_NOTES_LABELS.assignee}
          </dt>
          <dd>
            <MultiSelectField
              employeeOptions
              stackSelected
              employeePhotoUrl={(id) =>
                assignedRecipients.some(
                  (person) => (person.photo_user_id ?? person.id) === id,
                )
                  ? taskPhotoUrl(id)
                  : undefined
              }
              ariaLabel={CASE_NOTES_LABELS.assignee}
              error={hasFieldError(editKey, "recipient_ids")}
              overlayBoundary="[data-case-window]"
              options={editOptions}
              selectedValues={activeDraft.recipient_ids}
              disabled={disabled || isPending || isError}
              placeholder={FORM_HINT_LABELS.selectEmployees}
              onChange={(values) => {
                onStageEdit(
                  {
                    ...activeDraft,
                    observer_ids: (activeDraft.observer_ids ?? []).filter(
                      (id) => !values.includes(id),
                    ),
                    recipient_ids: values,
                  },
                  ["recipient_ids"],
                );
              }}
            />
          </dd>
        </div>
      ) : (
        <div className="grid min-w-0 justify-items-start text-left sm:col-start-5">
          <dt className={`pl-[calc(0.625rem+1px)] ${taskHeading}`}>
            {CASE_NOTES_LABELS.assignees}
          </dt>
          <dd className="mt-1 flex w-full min-w-0 flex-col items-start gap-1">
            {assignedRecipients.length
              ? assignedRecipients.map(
                  ({ name, id, photo_user_id, performing }, recipientIndex) => {
                    const personId = photo_user_id ?? id;
                    return (
                      <TaskPersonBadge
                        mediumWeight
                        muted={muted}
                        key={personId ?? recipientIndex}
                        userId={personId}
                        photoUrl={taskPhotoUrl(personId)}
                        name={name}
                        inactive={
                          assignedRecipients.length > 1 &&
                          (claimed || !!performer) &&
                          !performing
                        }
                      />
                    );
                  },
                )
              : "—"}
          </dd>
        </div>
      )}
    </dl>
  );
}

export function CaseTaskRow({
  entry,
  headerAction,
  number,
  status,
  kind,
  today,
  editing,
  disabled,
  editor,
  user,
  visible = true,
  recipientQuery,
  taskPhotoUrl,
  claim,
  setPendingDeletion,
  scrollWithinCase,
}) {
  const personal = kind === "reminder";
  const {
    taskEdits,
    stageTaskEdit: onStageEdit,
    clearTaskEdit,
    hasFieldError,
  } = editor;
  const [reassignEditing, setReassignEditing] = useState(false);
  const {
    author_photo_user_id,
    recipients: assignedRecipients = [],
    observers = [],
    message,
    reminder_date,
    created_on,
    created_at,
    completed_at,
    completion_task_id,
    review_task_id,
    terminate_task_id,
    review_state,
    claimed,
    revision,
    edit_request_id,
    edit_author_id,
    pendingDraft,
    can_reassign,
  } = entry;
  const editKey = taskEditKey(edit_author_id, edit_request_id);
  const editingReassignment =
    editing && can_reassign && (reassignEditing || !!taskEdits[editKey]);
  const activeDraft =
    editing &&
    edit_request_id &&
    !completed_at &&
    ((!claimed && !review_state) || editingReassignment)
      ? (pendingDraft ??
        taskEdits[editKey] ?? {
          request_id: edit_request_id,
          author_id: edit_author_id,
          expected_revision: revision,
          kind,
          message,
          reminder_date: formatDate(reminder_date),
          original_reminder_date: reminder_date,
          observer_ids: observers.map(({ id }) => id),
          recipient_ids: editingReassignment
            ? []
            : assignedRecipients
                .filter(({ id }) => id !== edit_author_id)
                .map(({ id }) => id),
        })
      : null;
  const canReview =
    review_task_id != null &&
    review_state === "review" &&
    author_photo_user_id === user?.id;
  const canTerminate = terminate_task_id != null;
  const actionTaskId = canReview
    ? review_task_id
    : (terminate_task_id ?? completion_task_id);
  const performer = assignedRecipients.find(({ completed }) => completed);
  const TaskIcon = personal ? CircleAlert : ClipboardCheck;
  const displayType = getCaseTaskType(entry, user?.id, kind);
  const muted =
    status === "completed" ||
    status === "terminated" ||
    (personal && status === "read");
  const creationDate = formatBusinessDateTime(created_at, created_on);
  const taskText =
    activeDraft && !editingReassignment ? (
      <AutoResizingTextarea
        ariaLabel={
          personal ? CASE_NOTES_LABELS.reminderText : CASE_NOTES_LABELS.taskText
        }
        value={activeDraft.message}
        error={hasFieldError(editKey, "message")}
        isDisabled={disabled}
        maxLength={2000}
        onChange={(message) =>
          onStageEdit({ ...activeDraft, message }, ["message"])
        }
      />
    ) : (
      <DataField
        value={message}
        isTextArea
        withShadow={!muted}
        textColorClassName={muted ? "text-slate-600" : undefined}
        fontWeightClassName="font-normal"
      />
    );
  return (
    <li
      id={`case-note-${entry.id}`}
      className="relative isolate min-w-0 pt-0 pr-3.25 pb-3.25 pl-4"
    >
      <TaskTypeOutline type={displayType} muted={muted} visible={visible} />
      <div
        data-card-tab
        className={`relative flex w-fit flex-wrap items-center gap-x-2 gap-y-1 py-1.5 pr-7 ${headerAction ? "max-w-[calc(100%-7rem)]" : editing && edit_request_id ? "max-w-[calc(100%-1rem)]" : "max-w-full"}`}
      >
        <span className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold whitespace-nowrap text-slate-900">
          <TaskIcon size={16} aria-hidden="true" />№
          {formatTaskNumber(entry.task_number, entry.direction) || number}
        </span>
        <span className="inline-flex shrink-0 whitespace-nowrap">
          <TaskTypeBadge type={displayType} muted={muted} />
        </span>
        {created_at ? (
          <time
            dateTime={created_at}
            className="shrink-0 text-xs whitespace-nowrap text-slate-600"
          >
            {creationDate}
          </time>
        ) : (
          created_on && (
            <span className="shrink-0 text-xs whitespace-nowrap text-slate-600">
              {creationDate}
            </span>
          )
        )}
      </div>
      {headerAction && (
        <div className="absolute -top-1 right-0">{headerAction}</div>
      )}
      <div
        className={`mt-3 ${
          personal
            ? "grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]"
            : "grid items-start gap-y-3 sm:grid-cols-[max-content_minmax(.75rem,1fr)_minmax(0,max-content)_minmax(.75rem,1fr)_minmax(8rem,max-content)_minmax(.75rem,1fr)_max-content]"
        }`}
      >
        <div
          className={
            personal ? "min-w-0" : "grid min-w-0 items-start gap-3 sm:contents"
          }
        >
          <dl className={`w-fit pr-3.75 ${personal ? "" : "sm:col-start-1"}`}>
            <dt className={`text-center ${taskHeading}`}>
              {REPAIR_FIELDS_LABELS.status}
            </dt>
            <dd className="mt-1">
              <TaskStatusBadge status={status} emphasizeFinal={muted} />
            </dd>
          </dl>
          {!personal && (
            <TaskPeople
              entry={entry}
              user={user}
              taskPhotoUrl={taskPhotoUrl}
              activeDraft={activeDraft}
              recipientQuery={recipientQuery}
              performer={performer}
              muted={muted}
              editKey={editKey}
              editor={editor}
              disabled={disabled}
            />
          )}
        </div>
        {activeDraft && !editingReassignment ? (
          <div
            className={`max-w-40 ${personal ? "sm:w-40 sm:justify-self-end" : "sm:col-start-7 sm:w-36 sm:justify-self-end sm:[&_label]:ml-0 sm:[&_label]:text-right sm:[&_label]:whitespace-nowrap"}`}
          >
            <DatePickerField
              label={
                personal
                  ? CASE_NOTES_LABELS.reminderDate
                  : CASE_NOTES_LABELS.deadline
              }
              value={activeDraft.reminder_date}
              error={hasFieldError(editKey, "reminder_date")}
              isEditing
              isDisabled={disabled}
              allowFuture
              minDate={personal ? nextBusinessDate(today) : undefined}
              onChange={(reminder_date) =>
                onStageEdit({ ...activeDraft, reminder_date }, [
                  "reminder_date",
                ])
              }
            />
          </div>
        ) : (
          <dl
            className={`space-y-1 text-sm sm:text-right ${personal ? "" : "sm:col-start-7"}`}
          >
            <dt className="text-xs leading-4 font-bold tracking-wider text-slate-500 uppercase antialiased">
              {personal
                ? CASE_NOTES_LABELS.reminderDate
                : CASE_NOTES_LABELS.deadline}
            </dt>
            <dd>
              <span
                className={`inline-block rounded-full border px-2.5 py-0.5 leading-4 font-medium tabular-nums ${muted ? "border-slate-300 bg-slate-50 text-slate-600" : personal || completed_at || review_state === "review" ? neutralDeadlineBadge : deadlineBadge(reminder_date, today)}`}
              >
                {formatDate(reminder_date)}
              </span>
            </dd>
          </dl>
        )}
      </div>
      <div className="mt-3">
        {!personal && activeDraft && !editingReassignment ? (
          <div className="mb-3">
            <MultiSelectField
              employeeOptions
              label={
                <span className="inline-flex items-center gap-1">
                  <Users size={14} aria-hidden="true" />
                  Копия:
                </span>
              }
              ariaLabel="Копия"
              placeholder="Укажите наблюдателей..."
              overlayBoundary="[data-case-window]"
              options={[
                ...recipientQuery.observerOptions,
                ...observers.filter(
                  ({ id }) =>
                    !recipientQuery.observerOptions.some(
                      (person) => person.id === id,
                    ),
                ),
              ].filter(
                ({ id }) =>
                  id !== edit_author_id &&
                  !activeDraft.recipient_ids.includes(id),
              )}
              selectedValues={activeDraft.observer_ids ?? []}
              disabled={
                disabled || recipientQuery.isPending || recipientQuery.isError
              }
              onChange={(observer_ids) =>
                onStageEdit({ ...activeDraft, observer_ids }, ["observer_ids"])
              }
            />
          </div>
        ) : (
          !personal &&
          observers.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-slate-600">
              <span className="inline-flex items-center gap-1">
                <Users size={15} aria-hidden="true" />
                Копия:
              </span>
              {observers.map(({ id, name }) => (
                <TaskPersonBadge
                  key={id}
                  name={name}
                  userId={id}
                  photoUrl={taskPhotoUrl(id)}
                  mediumWeight
                  muted={muted}
                />
              ))}
            </div>
          )
        )}
        {taskText}
        <TaskHistory
          key={`${muted}:${editing}`}
          entry={entry}
          today={today}
          taskPhotoUrl={taskPhotoUrl}
          scrollWithinCase={scrollWithinCase}
          muted={muted}
        />
        {editing && can_reassign && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2">
            <p className="text-sm text-amber-900">
              Прежний исполнитель больше не имеет доступа к случаю.
              {editingReassignment &&
                " Выберите исполнителей и сохраните карточку."}
            </p>
            <button
              type="button"
              className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-50"
              disabled={disabled}
              onClick={() => {
                if (editingReassignment)
                  clearTaskEdit(edit_author_id, edit_request_id);
                setReassignEditing(!editingReassignment);
              }}
            >
              {editingReassignment
                ? "Отменить переназначение"
                : "Назначить заново"}
            </button>
          </div>
        )}
        {personal && editing && edit_request_id && (
          <div className="mt-3 flex justify-end border-t border-slate-200 pt-2">
            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-lg bg-red-50 px-4 py-2 text-sm font-medium text-red-700 shadow-md hover:bg-red-100 disabled:opacity-50"
              disabled={disabled}
              onClick={() =>
                setPendingDeletion({
                  target: {
                    author_id: edit_author_id,
                    request_id: edit_request_id,
                    expected_revision:
                      taskEdits[editKey]?.expected_revision ?? revision,
                  },
                  personal: true,
                })
              }
            >
              <Trash2 size={16} aria-hidden="true" />
              Удалить
            </button>
          </div>
        )}
        {editing && actionTaskId != null && (
          <TaskActions
            entry={entry}
            actionTaskId={actionTaskId}
            canReview={canReview}
            canTerminate={canTerminate}
            editor={editor}
            editKey={editKey}
            disabled={disabled}
            claim={claim}
          />
        )}
      </div>
    </li>
  );
}
