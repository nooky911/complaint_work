import { useCaseWindowResize } from "../../hooks/useCaseWindowResize";
import { useBusinessDate } from "../../hooks/useBusinessDate";
import {
  CASE_VIEW_LABELS,
  SEARCH_LABELS,
  ACTION_LABELS,
  CASE_NOTES_LABELS,
  FEEDBACK_LABELS,
} from "../../constants/labels";
import { CountBadge } from "../common/CountBadge";
import { CaseEmptyState } from "./CaseEmptyState";
import { CaseTaskRow } from "./CaseTaskRow";
import { NewTaskForm } from "../tasks/NewTaskForm";
import { useEffect, useRef, useState } from "react";
import {
  getCaseTaskType,
  hasCaseTaskAction,
  isClosedTaskStatus,
  TASK_STATUS_PRIORITY,
  useTaskRecipients,
} from "../../hooks/api/useTasksApi";
import { caseTaskPhotoUrl } from "../../hooks/api/useProfilePhoto";
import { Bell, ClipboardList, CircleX, Plus } from "lucide-react";
import { DeleteConfirmDialog } from "../common/DeleteConfirmDialog";
import { ColorBlock } from "../shared/ColorBlock";

function EmptyTaskIcon({ className }) {
  return (
    <span className={`relative inline-flex ${className}`} aria-hidden="true">
      <ClipboardList className="h-full w-full" />
      <CircleX className="absolute -right-1 -bottom-0.5 h-3.5 w-3.5 rounded-full bg-white" />
    </span>
  );
}

function scrollWithinCase(content, start = null) {
  const scrollArea = content?.closest("[data-case-scroll-area]");
  if (!scrollArea) return;

  const viewport = scrollArea.getBoundingClientRect();
  const overflow = content.getBoundingClientRect().bottom - viewport.bottom;
  if (overflow <= 0) return;

  const padding = 12;
  const maxScroll = start
    ? start.getBoundingClientRect().bottom - viewport.top - padding
    : Infinity;
  const top = Math.min(overflow + padding, maxScroll);
  if (top <= 0) return;

  scrollArea.scrollBy({
    top,
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth",
  });
}

function getTaskStatus(
  { completed_at, review_state, pendingDraft, reminder_date },
  today,
) {
  if (review_state === "terminated") return "terminated";
  if (completed_at) return "completed";
  if (review_state) return review_state;
  const deadline = pendingDraft?.reminder_date ?? reminder_date;
  return deadline && deadline < today ? "overdue" : "active";
}

const taskTypeFilters = [
  ["all", SEARCH_LABELS.all],
  ["assigned", "Входящие"],
  ["authored", "Исходящие"],
  ["copy", "Копия"],
];
function EmptyTaskPanel({ label, createButton, framed }) {
  return (
    <div
      className={
        framed
          ? "mx-2 -mt-3 rounded-b-lg border-x border-b border-dashed border-slate-300 bg-slate-50/50 shadow-sm sm:mx-4"
          : undefined
      }
    >
      <CaseEmptyState icon={EmptyTaskIcon} label={label} compact>
        {createButton && <div className="mt-3">{createButton}</div>}
      </CaseEmptyState>
    </div>
  );
}

function TaskGroup({
  group,
  open,
  filter,
  onFilter,
  rows,
  renderRow,
  createButton,
  emptyCreateButton,
}) {
  const shown =
    filter === "all" ? rows : rows.filter(({ type }) => type === filter);
  const counts = { all: rows.length, assigned: 0, authored: 0, copy: 0 };
  for (const { type } of rows) counts[type] += 1;

  return (
    <section
      inert={!open}
      aria-hidden={!open || undefined}
      className={
        open
          ? undefined
          : "pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-clip"
      }
    >
      {rows.length > 0 && (
        <div
          role="group"
          aria-label={
            group === "closed"
              ? "Фильтры завершённых задач"
              : "Фильтры активных задач"
          }
          className="mx-2 -mt-px mb-3 flex flex-wrap items-center gap-1 rounded-b-lg border border-slate-200 bg-slate-200/60 px-2 py-1 sm:mx-4"
        >
          {taskTypeFilters.map(([type, text]) => (
            <button
              key={type}
              type="button"
              aria-pressed={filter === type}
              onClick={() => onFilter(type)}
              className={`rounded px-1.5 py-0.5 text-xs leading-4 whitespace-nowrap tabular-nums focus-visible:outline-2 focus-visible:outline-blue-600 motion-safe:transition-colors ${filter === type ? "bg-blue-100 font-semibold text-blue-800" : "text-slate-700 hover:bg-white/70"}`}
            >
              {text} {counts[type]}
            </button>
          ))}
        </div>
      )}
      {shown.length > 0 && (
        <ul className="mx-2 space-y-3 sm:mx-4">
          {shown.map((row, index) =>
            renderRow(row, true, index === 0 ? createButton : null),
          )}
        </ul>
      )}
      {open && rows.length > 0 && shown.length === 0 && (
        <EmptyTaskPanel
          label="Нет задач этого типа"
          createButton={emptyCreateButton}
          framed
        />
      )}
    </section>
  );
}

export function CaseTaskFields({
  caseId,
  kind,
  editing,
  disabled,
  editor,
  tasks,
  user,
  active,
  taskGroups,
  updateTaskGroup,
  targetId,
  scrollToInitialTask,
}) {
  const {
    taskDraft,
    newTasks,
    taskDeletions,
    completionDrafts,
    expireTaskCompletion,
    claimTask: onClaim,
    cancelTaskCompletion: onCancelCompletion,
  } = editor;
  const personal = kind === "reminder";
  const [pendingDeletion, setPendingDeletion] = useState(null);
  const draft = taskDraft[kind];
  const showCreateForm = Boolean(draft);
  const today = useBusinessDate();
  const [changingClaim, setChangingClaim] = useState(false);
  const [claimError, setClaimError] = useState("");

  async function changeClaim(taskId, release, revision) {
    if (changingClaim) return;
    setChangingClaim(true);
    setClaimError("");
    try {
      if (release) await onCancelCompletion(taskId);
      else await onClaim(taskId, revision);
      await tasks.refetch();
    } catch (error) {
      setClaimError(
        error.response?.data?.detail ||
          "Не удалось изменить исполнителя задачи",
      );
      await tasks.refetch();
    } finally {
      setChangingClaim(false);
    }
  }

  useEffect(() => {
    if (personal || !editing || disabled || !tasks.isSuccess) return;
    for (const [id, draft] of Object.entries(completionDrafts)) {
      if (!draft.expired && !hasCaseTaskAction(tasks.data, Number(id), draft)) {
        expireTaskCompletion(Number(id));
      }
    }
  }, [
    personal,
    editing,
    disabled,
    tasks.isSuccess,
    tasks.data,
    completionDrafts,
    expireTaskCompletion,
  ]);

  const visibleTasks = (tasks.data ?? [])
    .filter(
      (task) =>
        task.kind === kind &&
        (!editing ||
          !taskDeletions.some(
            (target) =>
              target.author_id === task.edit_author_id &&
              target.request_id === task.edit_request_id,
          )),
    )
    .sort((first, second) => first.id - second.id);
  const unavailableDrafts = personal
    ? []
    : Object.entries(completionDrafts).filter(
        ([id, draft]) =>
          draft.expired &&
          (!editing ||
            !visibleTasks.some(
              (task) =>
                task.completion_task_id === Number(id) ||
                task.review_task_id === Number(id) ||
                task.terminate_task_id === Number(id),
            )),
      );
  const createdRequestId = useRef(null);
  const showCreatedTask = (requestId) => {
    createdRequestId.current = requestId;
    if (!personal) {
      updateTaskGroup("selection", { group: "active" });
      updateTaskGroup("active", { filter: "authored" });
    }
  };
  useEffect(() => {
    if (!active || showCreateForm || createdRequestId.current == null) return;
    const row = document.getElementById(
      `case-note-${createdRequestId.current}`,
    );
    if (!row) return;
    createdRequestId.current = null;
    row.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, showCreateForm, newTasks]);

  const pendingTasks = editing
    ? newTasks.filter((task) => task.kind === kind)
    : [];
  const entries = [
    ...visibleTasks,
    ...pendingTasks.map((task) => ({
      id: task.request_id,
      edit_request_id: task.request_id,
      edit_author_id: task.author_id,
      author_name: user?.full_name,
      pendingDraft: task,
    })),
  ];

  const displayEntries = entries.map((entry, index) => ({
    entry,
    number: index + 1,
    status: personal
      ? entry.reminder_read_at
        ? "read"
        : "scheduled"
      : getTaskStatus(entry, today),
    type: getCaseTaskType(entry, user?.id, kind),
  }));
  displayEntries.sort(
    (first, second) =>
      (personal
        ? Number(first.status === "read") - Number(second.status === "read")
        : TASK_STATUS_PRIORITY[first.status] - TASK_STATUS_PRIORITY[second.status]) ||
      first.number - second.number,
  );

  const groups = { active: [], closed: [] };
  if (!personal) {
    for (const row of displayEntries) {
      groups[isClosedTaskStatus(row.status) ? "closed" : "active"].push(row);
    }
  }
  const selectedGroup =
    taskGroups?.selection?.group ??
    (groups.closed.some(({ entry }) => entry.id === targetId)
      ? "closed"
      : "active");
  const captureHeight = useCaseWindowResize(selectedGroup);
  const groupViews = Object.entries(groups).map(([group, rows]) => {
    const choice = taskGroups?.[group];
    const target =
      targetId == null ? null : rows.find(({ entry }) => entry.id === targetId);
    return {
      group,
      rows,
      open: group === selectedGroup,
      filter: choice?.filter ?? "all",
      target,
    };
  });
  const targetVisible =
    targetId != null &&
    (personal
      ? displayEntries.some(({ entry }) => entry.id === targetId)
      : groupViews.some(
          ({ target, open, filter }) =>
            target && open && (filter === "all" || target.type === filter),
        ));
  useEffect(() => {
    if (targetVisible) {
      scrollToInitialTask(document.getElementById(`case-note-${targetId}`));
    }
  }, [targetId, targetVisible, scrollToInitialTask]);

  const recipientQuery = useTaskRecipients(
    user?.id,
    caseId,
    editing &&
      !disabled &&
      !personal &&
      (showCreateForm ||
        visibleTasks.some((task) => task.edit_request_id) ||
        pendingTasks.length > 0),
  );
  const taskPhotoUrl = (personId) =>
    caseTaskPhotoUrl(caseId, personId, user?.id);
  const claim = { changingClaim, changeClaim, setClaimError };

  const emptyState =
    !showCreateForm &&
    tasks.isSuccess &&
    (displayEntries.length === 0 ||
      (!personal && groups[selectedGroup].length === 0));
  const hasTaskGroups = !personal && displayEntries.length > 0;
  const createButton =
    editing && !showCreateForm ? (
      <button
        type="button"
        className="inline-flex items-center gap-2 rounded-lg bg-[#245BC5] px-4 py-2 text-sm font-medium text-white shadow-md hover:bg-[#1D4CA8] disabled:opacity-50"
        disabled={disabled}
        onClick={() => editor.setTaskDraft(kind, {})}
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        {ACTION_LABELS.create}
      </button>
    ) : null;

  const compactCreateButton = createButton && (
    <span className="contents [&>button]:gap-1 [&>button]:px-2 [&>button]:pt-2 [&>button]:pb-1.5 [&>button]:text-sm [&>button]:leading-4">
      {createButton}
    </span>
  );

  const renderRow = (
    { entry, number, status },
    open = true,
    headerAction = null,
  ) => (
    <CaseTaskRow
      key={entry.id}
      entry={entry}
      headerAction={headerAction}
      number={number}
      status={status}
      kind={kind}
      visible={active && open}
      today={today}
      editing={editing}
      disabled={disabled}
      editor={editor}
      user={user}
      recipientQuery={recipientQuery}
      taskPhotoUrl={taskPhotoUrl}
      claim={claim}
      scrollWithinCase={scrollWithinCase}
      setPendingDeletion={setPendingDeletion}
    />
  );

  return (
    <ColorBlock
      blockTitle={
        <span className="inline-flex items-center gap-1">
          {personal ? "Напоминания" : CASE_VIEW_LABELS.notes}
          {personal && tasks.isSuccess && entries.length > 0 && (
            <CountBadge count={entries.length} />
          )}
        </span>
      }
      blockIcon={
        personal ? (
          <Bell size={16} className="text-[#6766ca]" />
        ) : (
          <ClipboardList size={16} className="text-red-700" />
        )
      }
      blockColor={personal ? "blue" : "red"}
      joinedHeader={emptyState && !hasTaskGroups}
      headerActions={
        !personal &&
        tasks.isSuccess &&
        displayEntries.length > 0 && (
          <div
            role="group"
            aria-label="Разделы задач"
            className="relative -my-1 ml-auto grid h-6 grid-cols-2 rounded bg-slate-200/70"
          >
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute inset-y-0 left-0 w-1/2 rounded border border-slate-300 bg-white shadow-xs motion-safe:transition-transform motion-safe:duration-200 ${selectedGroup === "closed" ? "translate-x-full" : ""}`}
            />
            {groupViews.map(({ group, rows, open }) => (
              <button
                key={group}
                type="button"
                aria-pressed={open}
                onClick={(event) => {
                  if (open) return;
                  captureHeight(event.currentTarget);
                  updateTaskGroup("selection", { group });
                }}
                className={`relative inline-flex h-full items-center justify-center rounded px-2.5 text-xs leading-none font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600 motion-safe:transition-colors ${open ? "text-slate-800" : "text-slate-600 hover:text-slate-900"}`}
              >
                {group === "active" ? "Активные" : "Завершённые"} {rows.length}
              </button>
            ))}
          </div>
        )
      }
      bareContent={!emptyState || hasTaskGroups}
      contentClassName="border-dashed border-slate-300 bg-slate-50/50"
    >
      {tasks.isPending && (
        <p className="text-sm text-slate-600">{FEEDBACK_LABELS.loading}</p>
      )}
      {tasks.isError && (
        <p role="alert" className="text-sm text-red-600">
          Не удалось загрузить задачи
        </p>
      )}
      {emptyState && (
        <EmptyTaskPanel
          framed={hasTaskGroups}
          createButton={createButton}
          label={
            personal
              ? "Нет активных напоминаний"
              : displayEntries.length === 0
                ? "Нет задач"
                : selectedGroup === "active"
                  ? "Нет активных задач"
                  : "Нет завершённых задач"
          }
        />
      )}
      {editing && showCreateForm && (
        <NewTaskForm
          onCreated={showCreatedTask}
          kind={kind}
          editor={editor}
          recipientQuery={recipientQuery}
          disabled={disabled}
          user={user}
        />
      )}
      {displayEntries.length > 0 &&
        (personal ? (
          <ul className="mx-2 space-y-3 sm:mx-4">
            {displayEntries.map((row, index) =>
              renderRow(row, true, index === 0 ? compactCreateButton : null),
            )}
          </ul>
        ) : (
          <div
            className={
              !showCreateForm && groups[selectedGroup].length > 0
                ? "relative -mt-3"
                : "relative"
            }
          >
            {groupViews.map(({ group, rows, open, filter }) => (
              <TaskGroup
                key={group}
                group={group}
                rows={rows}
                open={open}
                filter={filter}
                onFilter={(type) => updateTaskGroup(group, { filter: type })}
                renderRow={renderRow}
                createButton={rows.length > 0 ? compactCreateButton : null}
                emptyCreateButton={createButton}
              />
            ))}
          </div>
        ))}
      {unavailableDrafts.map(([id, draft]) => (
        <div
          key={id}
          className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3"
        >
          <p role="status" className="text-sm text-amber-900">
            Комментарий не отправлен: право на действие с задачей изменилось.
            Текст можно скопировать.
          </p>
          <textarea
            aria-label="Несохранённый комментарий"
            className="w-full rounded-md border border-slate-300 bg-white p-2 text-sm"
            value={draft.message}
            readOnly
          />
          <button
            type="button"
            className="text-sm font-medium text-amber-900 underline disabled:opacity-50"
            disabled={disabled}
            onClick={() => onCancelCompletion(Number(id))}
          >
            Удалить черновик
          </button>
        </div>
      ))}
      {claimError && (
        <p role="alert" className="text-sm text-red-700">
          {claimError}
        </p>
      )}
      {!emptyState &&
        createButton &&
        (personal
          ? displayEntries.length === 0
          : !groups[selectedGroup].length) && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="ml-auto">{createButton}</div>
          </div>
        )}
      <DeleteConfirmDialog
        show={pendingDeletion !== null}
        fileName={null}
        title={
          pendingDeletion?.personal ? "Удалить напоминание?" : "Удалить задачу?"
        }
        message={`Запись будет удалена после сохранения карточки. ${CASE_NOTES_LABELS.deleteHistoryNotice}`}
        isDeleting={disabled}
        onCancel={() => setPendingDeletion(null)}
        onConfirm={() => {
          editor.stageTaskDeletion(pendingDeletion.target);
          if (pendingDeletion.completionTaskId != null) {
            onCancelCompletion(pendingDeletion.completionTaskId);
          }
          setPendingDeletion(null);
        }}
      />
    </ColorBlock>
  );
}
