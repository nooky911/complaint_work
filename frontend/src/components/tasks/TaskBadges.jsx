import {
  Ban,
  Bell,
  CheckCircle,
  CircleAlert,
  ClipboardList,
  Clock,
  RefreshCw,
  RotateCcw,
  Send,
  Users,
} from "lucide-react";
import { CASE_NOTES_LABELS } from "../../constants/labels";
import { IncomingTaskIcon } from "../common/IncomingTaskIcon";
import { TabbedCardOutline } from "../shared/TabbedCardOutline";

const taskStatuses = {
  scheduled: {
    label: "Запланировано",
    icon: Clock,
    colors: "border-blue-300 bg-blue-100",
    textColor: "text-blue-800",
  },
  read: {
    label: "Прочитано",
    icon: CheckCircle,
    colors: "border-green-300 bg-green-100",
    textColor: "text-green-800",
  },
  review: {
    label: CASE_NOTES_LABELS.review,
    icon: ClipboardList,
    colors: "border-orange-300 bg-orange-100",
    textColor: "text-orange-800",
  },
  rework: {
    label: CASE_NOTES_LABELS.rework,
    icon: RotateCcw,
    colors: "border-amber-400 bg-amber-100",
    textColor: "text-amber-900",
  },
  active: {
    label: "В работе",
    icon: RefreshCw,
    colors: "border-blue-300 bg-blue-100",
    textColor: "text-blue-800",
  },
  overdue: {
    label: "Просрочено",
    icon: CircleAlert,
    colors: "border-red-700 bg-red-600",
    textColor: "text-white",
  },
  terminated: {
    label: "Прекращено",
    icon: Ban,
    colors: "border-red-300 bg-red-100",
    textColor: "text-red-700",
  },
  completed: {
    label: "Завершено",
    icon: CheckCircle,
    colors: "border-green-300 bg-green-100",
    textColor: "text-green-800",
  },
};

const emphasizedSuccessColors = "border-green-400 bg-green-200";
const emphasizedFinalStatusColors = {
  completed: emphasizedSuccessColors,
  read: emphasizedSuccessColors,
  terminated: "border-red-400 bg-red-200",
};

export function TaskStatusBadge({
  status,
  iconSize = 13,
  emphasizeFinal = false,
}) {
  const { label, icon: Icon, colors, textColor } = taskStatuses[status];
  const badgeColors = emphasizeFinal
    ? (emphasizedFinalStatusColors[status] ?? colors)
    : colors;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${badgeColors} ${textColor}`}
    >
      <Icon size={iconSize} className="shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}

const taskTypes = {
  reminder: {
    label: CASE_NOTES_LABELS.reminder,
    icon: Bell,
    colors: "bg-sky-100 text-sky-800",
    outline: "stroke-sky-500",
  },
  authored: {
    label: "Исходящая",
    icon: Send,
    colors: "bg-orange-100 text-orange-800",
    outline: "stroke-orange-500",
  },
  assigned: {
    label: "Входящая",
    icon: IncomingTaskIcon,
    colors: "bg-blue-100 text-blue-800",
    outline: "stroke-blue-600",
  },
  copy: {
    label: "Копия",
    icon: Users,
    colors: "bg-slate-100 text-slate-700",
    outline: "stroke-slate-400",
  },
};

export function TaskTypeBadge({ type, muted = false }) {
  const { label, icon: Icon, colors } = taskTypes[type];
  const badgeColors = muted ? "bg-slate-200 text-slate-600" : colors;
  return (
    <span
      title={label}
      className={`inline-flex min-w-0 items-center gap-1 rounded px-1.5 text-xs font-medium ${badgeColors}`}
    >
      <Icon size={13} className="shrink-0" aria-hidden="true" />
      <span className="truncate">{label}</span>
    </span>
  );
}

export function TaskTypeOutline({ type, muted, visible }) {
  return (
    <TabbedCardOutline
      tabOnly
      visible={visible}
      color={muted ? "stroke-slate-400" : taskTypes[type].outline}
    />
  );
}
