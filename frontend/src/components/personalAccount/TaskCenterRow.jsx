import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle, ChevronDown, Clock, CornerDownRight, Users } from "lucide-react";
import { CASE_NOTES_LABELS } from "../../constants/labels";
import { formatRecentDateTime, formatTaskCreatedAt, formatTaskNumber } from "../../utils/formatters";
import { getBusinessDate } from "../../utils/businessDate";
import { getCaseListLink } from "../../utils/userSections";
import { caseTaskPhotoUrl } from "../../hooks/api/useProfilePhoto";
import { DataField } from "../inputs/DataField";
import { AnimatedCollapse } from "../common/AnimatedCollapse";
import ShortUserName from "../common/ShortUserName";
import { TaskStatusBadge, TaskTypeBadge } from "../tasks/TaskBadges";
import { TaskCenterActions } from "./TaskCenterActions";

const dateFormat = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Asia/Yekaterinburg",
});
const formatDate = (value) =>
  value ? dateFormat.format(new Date(value)) : "—";

function TaskObservers({ row, userId }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative z-10 text-xs text-slate-600">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((previous) => !previous)}
        className="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-1 hover:bg-slate-100"
      >
        <Users size={14} aria-hidden="true" />
        Копия: {row.observers.length}
        <ChevronDown
          size={14}
          className={`motion-safe:transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>
      <AnimatedCollapse open={open}>
        <div className="flex flex-col items-start gap-1 pt-1">
          {row.observers.map(({ id, name }) => (
            <ShortUserName
              key={id}
              name={name}
              userId={id}
              photoUrl={caseTaskPhotoUrl(row.case_id, id, userId)}
              className="rounded-full border border-slate-200 bg-white px-2 py-0.5"
            />
          ))}
        </div>
      </AnimatedCollapse>
    </div>
  );
}

function ParticipantIndicator({ completed, overdue = false, label }) {
  const Icon = completed ? CheckCircle : Clock;
  return (
    <span
      className={`pointer-events-none absolute -top-1 -right-1 grid size-4 place-items-center rounded-full ring-1 ring-white ${completed ? "bg-green-100 text-green-700" : overdue ? "bg-red-100 text-red-700" : "bg-blue-100 text-blue-700"}`}
    >
      <Icon size={12} role="img" aria-label={label} />
    </span>
  );
}

function unreadTaskKey(row, userId, today) {
  if (row.kind !== "task") return null;

  const initiatedByViewer = row.author_id === userId;
  const performedByViewer =
    !initiatedByViewer && row.assigned && row.completed_by_id === userId;
  const isReview = row.status === "review" && row.latest_action === "submit";
  const isReturn = row.status === "rework" && row.latest_action === "return";
  const isAcceptance =
    row.status === "completed" && row.latest_action === "accept";

  if (isReview || isReturn || isAcceptance) {
    const isRecipient = isReview ? initiatedByViewer : performedByViewer;
    if (
      !isRecipient ||
      !row.latest_action_at ||
      getBusinessDate(new Date(row.latest_action_at)) !== today
    ) {
      return null;
    }
    return `${row.request_id}:${row.latest_action}:${row.latest_action_at}`;
  }

  return row.assigned && !initiatedByViewer && row.created_on === today
    ? row.request_id
    : null;
}

export function TaskCenterRow({
  row,
  userId,
  today,
  seen,
  markSeen,
  tab,
  selectedRowId,
  setSelectedRowId,
  historyOpen,
  setHistoryOpen,
  highlight,
  focusRowRef,
}) {
  const status =
    row.kind === "reminder"
      ? row.reminder_read_at
        ? "read"
        : "scheduled"
      : row.status;
  const recipients = row.recipients ?? [];
  const performerId =
    row.in_progress_by_id ?? row.completed_by_id;
  const isTask = row.kind === "task";
  const isCompleted = isTask && status === "completed";
  const awaitingReview = isTask && status === "review";
  const currentExecutorId =
    performerId ??
    (recipients.length === 1 ? recipients[0].id : null);
  const needsRework = status === "rework";
  const actionLabel =
    status === "review" && row.author_id === userId
      ? "Принять работы"
      : needsRework &&
          row.assigned &&
          row.completed_by_id === userId
        ? "Доработать"
        : null;
  const reply = needsRework
    ? row.rework_comment?.trim()
    : row.kind === "task" && row.completion_message?.trim();
  const replyAt = needsRework
    ? row.latest_action_at
    : row.completion_reply_at;
  const respondent = needsRework
    ? { name: row.author_name, id: row.author_id }
    : row.recipients?.find(
        ({ id }) => id === row.completed_by_id,
      );
  const unreadKey = unreadTaskKey(row, userId, today);
  const unread =
    unreadKey != null &&
    !(seen.day === today && seen.ids.includes(unreadKey));
  const type =
    row.kind === "reminder"
      ? "reminder"
      : row.author_id === userId
        ? "authored"
        : row.observing
          ? "copy"
          : "assigned";
  const selected = isTask && row.id === selectedRowId;
  const TaskText = isTask ? "button" : "span";
  return (
    <>
      <tr
        ref={highlight === row.id ? focusRowRef : null}
        data-selected={selected || undefined}
        className={`group/task-row relative focus-within:bg-blue-50 hover:bg-blue-50 motion-safe:transition-colors [&:not(:last-child)>td]:border-b [&>td]:border-slate-200 ${selected ? "bg-blue-50 [&>td:first-child]:shadow-[inset_3px_0_0_var(--color-blue-600)]" : ""} ${unread ? "font-bold **:font-bold!" : ""} ${highlight === row.id ? "outline-2 -outline-offset-2 outline-blue-500" : ""}`}
      >
        <td className="py-2 pr-3 pl-2 whitespace-nowrap">
          <TaskStatusBadge status={status} iconSize={20} />
        </td>
        <td className="px-3 py-2">
          {(row.task_number != null ||
            tab === "all" ||
            tab === "completed") && (
            <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              {row.task_number != null && (
                <span className="font-semibold text-slate-900 underline underline-offset-2">
                  №
                  {formatTaskNumber(
                    row.task_number,
                    row.direction,
                  )}
                </span>
              )}
              {(tab === "all" || tab === "completed") && (
                <TaskTypeBadge type={type} />
              )}
            </div>
          )}
          <TaskText
            className={`block text-left leading-[1.4] font-normal wrap-anywhere text-slate-900 ${isTask ? "cursor-pointer after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:outline-blue-600" : ""}`}
            {...(isTask
              ? {
                  type: "button",
                  "aria-expanded": selected,
                  onClick: () => {
                    if (unread) markSeen(unreadKey);
                    setHistoryOpen(false);
                    setSelectedRowId(selected ? null : row.id);
                  },
                }
              : {})}
          >
            {actionLabel ? (
              <>
                {status === "review" ? (
                  <span className="font-semibold">
                    {actionLabel}:
                  </span>
                ) : (
                  `${actionLabel}:`
                )}
                {` «${row.message}»`}
              </>
            ) : (
              row.message
            )}
          </TaskText>
          {reply && !(selected && historyOpen) && (
            <div className="mt-2 ml-2 flex min-w-0 items-start gap-2 text-sm text-slate-700">
              <CornerDownRight
                size={16}
                className="mt-1 shrink-0 text-slate-500"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-xs font-medium text-slate-600">
                    {CASE_NOTES_LABELS.reply}
                  </span>
                  {respondent && (
                    <ShortUserName
                      name={respondent.name}
                      userId={respondent.id}
                      photoUrl={caseTaskPhotoUrl(
                        row.case_id,
                        respondent.id,
                        userId,
                      )}
                      className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-900"
                    />
                  )}
                  {replyAt && (
                    <time
                      dateTime={replyAt}
                      className="text-xs font-normal whitespace-nowrap text-slate-800"
                    >
                      {formatRecentDateTime(replyAt, today)}
                    </time>
                  )}
                </div>
                <div className="mt-1">
                  <DataField
                    isTextArea
                    fontWeightClassName="font-normal"
                    textColorClassName="text-slate-900"
                    value={
                      <p className="line-clamp-2" title={reply}>
                        {reply}
                      </p>
                    }
                  />
                </div>
              </div>
            </div>
          )}
        </td>
        <td className="px-2 py-2 whitespace-nowrap">
          <Link
            {...getCaseListLink({
              direction: row.direction,
              caseId: row.case_id,
              number: row.display_number,
            })}
            className="relative z-10 inline-block font-semibold text-slate-900 underline-offset-2 hover:text-blue-700 hover:underline focus-visible:text-blue-700 focus-visible:underline"
            onClick={() => {
              if (unread) markSeen(unreadKey);
            }}
          >
            №{row.display_number}
          </Link>
        </td>
        <td className="px-2 py-2">
          <span className="relative inline-flex">
            <ShortUserName
              name={row.author_name}
              userId={row.author_id}
              photoUrl={caseTaskPhotoUrl(
                row.case_id,
                row.author_id,
                userId,
              )}
              className="rounded-full border border-slate-200 bg-white px-2 py-0.5 whitespace-nowrap text-slate-900"
            />
            {(awaitingReview || isCompleted) && (
              <ParticipantIndicator
                completed={isCompleted}
                label={
                  isCompleted
                    ? "Завершено"
                    : CASE_NOTES_LABELS.review
                }
              />
            )}
          </span>
        </td>
        <td className="px-2 py-2">
          <div className="flex flex-col items-start gap-1">
            {recipients.map(({ id, name }) => (
              <span key={id} className="relative inline-flex">
                <ShortUserName
                  name={name}
                  userId={id}
                  photoUrl={caseTaskPhotoUrl(
                    row.case_id,
                    id,
                    userId,
                  )}
                  className={`rounded-full border border-slate-200 bg-white px-2 py-0.5 whitespace-nowrap text-slate-900 ${recipients.length > 1 && performerId != null && id !== performerId ? "opacity-55 grayscale" : ""}`}
                />
                {(isCompleted ||
                  (isTask &&
                    status !== "terminated" &&
                    !awaitingReview &&
                    (id === currentExecutorId ||
                      (recipients.length > 1 &&
                        currentExecutorId == null)))) && (
                  <ParticipantIndicator
                    completed={isCompleted}
                    overdue={status === "overdue"}
                    label={
                      isCompleted
                        ? "Завершено"
                        : status === "overdue"
                          ? "Просрочено"
                          : "В работе"
                    }
                  />
                )}
              </span>
            ))}
            {!!row.observers?.length && (
              <TaskObservers row={row} userId={userId} />
            )}
          </div>
        </td>
        <td className="px-2 py-2 whitespace-nowrap">
          {formatTaskCreatedAt(row.created_at, row.created_on)}
        </td>
        <td className="px-2 py-2 whitespace-nowrap">
          {formatDate(row.reminder_date)}
        </td>
        <td className="px-2 py-2 whitespace-nowrap">
          {formatDate(
            row.kind === "reminder"
              ? row.reminder_read_at
              : row.completed_at,
          )}
        </td>
      </tr>
      <tr className="has-[td:empty]:hidden">
        <td colSpan={8}>
          <AnimatedCollapse open={selected}>
            <div className="border-b border-slate-200">
              <TaskCenterActions
                row={row}
                userId={userId}
                today={today}
                historyOpen={historyOpen}
                onToggleHistory={() =>
                  setHistoryOpen((open) => !open)
                }
              />
            </div>
          </AnimatedCollapse>
        </td>
      </tr>
    </>
  );
}
