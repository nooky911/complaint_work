import { CASE_VIEW_LABELS } from "./labels";
import { Bookmark, Clock, Layers3, RefreshCw, FileText, CheckCircle } from "lucide-react";

// Суточные поступления в категорию считаются отдельно от текущего остатка.
export const caseStats = [
  {
    title: "Всего случаев",
    total: true,
    field: "total",
    icon: Layers3,
    color: "bg-[#eeecfa] text-indigo-600",
  },
  {
    title: "В работе",
    field: "in_progress",
    icon: RefreshCw,
    color: "bg-[#edf4fd] text-blue-600",
  },
  {
    title: "Просроченные",
    field: "overdue",
    icon: Clock,
    color: "bg-[#feeeee] text-red-600",
  },
  {
    title: "Ожидает АИ",
    field: "awaiting_research",
    icon: FileText,
    color: "bg-[#f0f5e8] text-lime-700",
  },
  {
    title: "Завершено",
    field: "completed",
    icon: CheckCircle,
    color: "bg-[#eaf5ef] text-emerald-700",
  },
  {
    title: CASE_VIEW_LABELS.controlled,
    field: "controlled",
    icon: Bookmark,
    color: "bg-[#f3eefc] text-violet-600",
  },
];
