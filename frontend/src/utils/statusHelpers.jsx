import { CASE_VIEW_LABELS } from "../constants/labels";
import { calendarDaysBetween, getBusinessDate } from "./businessDate";
import {
  CheckCircle,
  UserCheck,
  Mail,
  Send,
  AlertCircle,
  Clock,
  HelpCircle,
  FileText,
} from "lucide-react";

const fileAlertIcon = function FileAlert({ className }) {
  return (
    <div className="relative inline-flex items-center justify-center">
      <FileText className={className} />
      <AlertCircle className="absolute -top-1.5 -right-1.5 h-3.5 w-3.5 fill-red-600 stroke-3 text-white" />
    </div>
  );
};

export const getStatusConfig = (item, businessDate = getBusinessDate(), rules) => {
  const getDaysDiff = (date) => calendarDaysBetween(date, businessDate);
  const rawStatus = item.status || item.calculated_status || CASE_VIEW_LABELS.newCase;
  const ww = item.warranty_work || {};
  const awaitingFirstNotice = rawStatus === "Ожидает отправки уведомления поставщику";
  const wd = item.waybill_doc || {};

  const baseRing = "ring-2 ring-inset ring-white/50 border-transparent";

  const STYLE_RED = `bg-red-600 text-white shadow-lg ring-2 ring-inset ring-white/80`;
  const STYLE_YELLOW = `bg-yellow-400 text-slate-900 shadow-md ring-2 ring-inset ring-black/10`;
  const STYLE_GREEN = `bg-emerald-600 text-white shadow-md ${baseRing}`;
  const STYLE_ORANGE = `bg-orange-500 text-white shadow-md ${baseRing}`;
  const STYLE_BLUE = `bg-[#92d050] text-black shadow-md ${baseRing}`;

  // ЗАВЕРШЕНО
  if (rawStatus === "Завершено") {
    return { style: STYLE_GREEN, icon: CheckCircle };
  }

  // ОБОРУДОВАНИЕ ЗАМЕНЕНО / ОЖИДАЕТ АИ
  if (rules?.research.includes(rawStatus.toLowerCase().replaceAll(" / ", "/"))) {
    return { style: STYLE_BLUE, icon: FileText };
  }

  // ПРОЦЕССЕ
  const orangeStatuses = [
    "Решение принято",
    "Ответ получен",
    "Уведомление отправлено",
  ];
  if (orangeStatuses.includes(rawStatus)) {
    const icons = {
      "Решение принято": UserCheck,
      "Ответ получен": Mail,
      "Уведомление отправлено": Send,
    };
    return { style: STYLE_ORANGE, icon: icons[rawStatus] || Send };
  }

  if (rawStatus.startsWith("Ожидает") || rawStatus === CASE_VIEW_LABELS.newCase) {
    const [field, days] = rules?.deadlines[rawStatus] ?? [null, rules?.default_days];
    const date = field
      ? (item[field] ?? ww[field] ?? wd[field])
      : ww.notification_date || item.fault_date;
    const isRed = item.is_overdue ?? (
      rawStatus === rules?.repeat_notice
        ? rules.repeat_types.includes(item.repair_type_id) && !!wd.ttn_from_rc
        : date && getDaysDiff(date) >= days
    );
    if (isRed) return { style: STYLE_RED, icon: fileAlertIcon };
    const icon = rawStatus === "Ожидает ответа Поставщика"
      ? Mail
      : awaitingFirstNotice || rawStatus === CASE_VIEW_LABELS.newCase || (!field && !date) ? AlertCircle : Clock;
    return { style: STYLE_YELLOW, icon };
  }

  // Дефолт (если пришло что-то совсем непонятное)
  return {
    style: `bg-slate-500 text-white shadow-md ${baseRing}`,
    icon: HelpCircle,
  };
};
