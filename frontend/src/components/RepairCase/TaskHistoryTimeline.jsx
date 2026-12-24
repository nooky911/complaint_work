import {
  Ban,
  CheckCircle,
  CornerDownRight,
  RotateCcw,
  Users,
} from "lucide-react";
import { taskHistoryLabels } from "./taskHistory";
import { formatRecentDateTime } from "../../utils/formatters";
import ShortUserName from "../common/ShortUserName";
import { DataField } from "../inputs/DataField";

const personBadgeStyle =
  "justify-center rounded-full border border-slate-300 px-2.5 py-0.5 leading-4";

export function TaskPersonBadge({
  name,
  userId,
  photoUrl,
  completed,
  inactive = false,
  compact = false,
  mediumWeight = false,
  muted = false,
  completionLabel = "Принял задачу",
}) {
  return (
    <ShortUserName
      avatarClassName={muted ? "size-4 text-slate-500" : undefined}
      className={`${personBadgeStyle} ${muted ? "bg-slate-50 text-slate-600" : "bg-white text-slate-900"} ${compact ? "text-xs" : "text-sm"} ${mediumWeight ? "font-medium" : "font-normal"} tracking-normal normal-case ${inactive ? "opacity-55 grayscale" : ""}`}
      name={name}
      userId={userId}
      photoUrl={photoUrl}
    >
      {completed && (
        <CheckCircle
          size={14}
          className="shrink-0 text-green-700"
          role="img"
          aria-label={completionLabel}
        />
      )}
    </ShortUserName>
  );
}

const eventStyles = {
  submit: {
    label: taskHistoryLabels.submit,
    Icon: CornerDownRight,
    color: "text-slate-600",
  },
  return: {
    label: taskHistoryLabels.return,
    Icon: RotateCcw,
    color: "text-orange-700",
  },
  accept: {
    label: taskHistoryLabels.accept,
    Icon: CheckCircle,
    color: "text-green-700",
  },
  terminate: {
    label: taskHistoryLabels.terminate,
    Icon: Ban,
    color: "text-red-700",
  },
  reassign: {
    label: taskHistoryLabels.reassign,
    Icon: Users,
    color: "text-slate-600",
  },
};

export function TaskHistoryTimeline({
  entry,
  events,
  today,
  taskPhotoUrl,
  muted = false,
}) {
  return (
    <ol className="text-sm">
      {events.map((event, index) => {
        const { action, message, at, name } = event;
        const { label, Icon, color } = eventStyles[action] ?? {
          label: "Событие задачи",
          Icon: CornerDownRight,
          color: "text-slate-600",
        };
        const person = entry.recipients?.find(
          (recipient) => recipient.name === name,
        );
        const personId =
          name === entry.author_name
            ? entry.author_photo_user_id
            : (person?.photo_user_id ?? person?.id);
        const completedResult =
          action === "submit" &&
          index === events.length - 1 &&
          Boolean(entry.completed_at);
        return (
          <li
            key={`${at ?? "history"}:${index}`}
            className="relative pl-8.5 not-last:pb-3 not-last:before:absolute not-last:before:top-3 not-last:before:-bottom-3 not-last:before:left-3 not-last:before:w-px not-last:before:bg-slate-300"
          >
            <span
              className={`absolute top-0 left-0 grid size-6 place-items-center rounded-full border border-slate-200 ${muted ? "bg-slate-50" : "bg-white"} ${color}`}
            >
              <Icon size={15} aria-hidden="true" />
            </span>
            <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1">
              <span className={`font-medium ${color}`}>{label}</span>
              {name && (
                <TaskPersonBadge
                  compact
                  muted={muted}
                  name={name}
                  userId={personId}
                  photoUrl={taskPhotoUrl(personId)}
                  completed={action === "accept" || completedResult}
                  completionLabel={
                    completedResult ? "Выполнил задачу" : undefined
                  }
                />
              )}
              {at && (
                <time
                  dateTime={at}
                  className={`text-xs whitespace-nowrap ${muted ? "text-slate-600" : "text-slate-900"}`}
                >
                  {formatRecentDateTime(at, today)}
                </time>
              )}
            </div>
            {message && (
              <div className="mt-1.5">
                <DataField
                  value={message}
                  isTextArea
                  withShadow={!muted}
                  textColorClassName={muted ? "text-slate-600" : undefined}
                  fontWeightClassName="font-normal"
                />
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
