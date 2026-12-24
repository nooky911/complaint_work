import { calendarDaysBetween, getBusinessDate } from "./businessDate";
import { REPAIR_FIELDS_LABELS } from "../constants/labels";
import { activeSections } from "../constants/sections_mask";

export const DATE_MASK = "__.__.____";

export const formatSectionMask = (mask) => {
  if (!mask || typeof mask !== "number") return "—";

  const active = activeSections(mask).map(({ label }) => label);

  return active.length > 0 ? active.join(", ") : "—";
};

export const formatDate = (dateStr) => {
  if (!dateStr || dateStr === "—" || dateStr === DATE_MASK) return "—";

  if (/^\d{2}\.\d{2}\.\d{4}$/.test(dateStr)) return dateStr;

  try {
    const pureDate = dateStr.includes("T") ? dateStr.split("T")[0] : dateStr;
    if (pureDate.includes("-")) {
      const [year, month, day] = pureDate.split("-");
      return `${day}.${month}.${year}`;
    }
    return dateStr;
  } catch {
    return dateStr;
  }
};

const businessDateTimeFormat = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Asia/Yekaterinburg",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export const formatTaskNumber = (number, direction) =>
  number != null ? `${number}${direction === "train" ? "П" : "Л"}` : "";

/** Форматирует точное время события в часовом поясе приложения. */
export function formatBusinessDateTime(timestamp, fallbackDate) {
  const instant = timestamp ? new Date(timestamp) : null;
  return instant && Number.isFinite(instant.getTime())
    ? businessDateTimeFormat.format(instant).replace(", ", " ")
    : formatDate(fallbackDate);
}

export const formatTaskCreatedAt = formatBusinessDateTime;

export function formatRecentDateTime(timestamp, today, date) {
  const formatted = formatTaskCreatedAt(timestamp, date);
  if (!timestamp) return formatted;
  const age = calendarDaysBetween(getBusinessDate(new Date(timestamp)), today);
  const day = ["Сегодня", "Вчера", "Позавчера"][age];
  return day ? `${day} ${formatted.slice(-5)}` : formatted;
}

/** Плашка случая относится к назначенному ответственному, а не к автору правки. */
export function getCaseResponsible(caseData) {
  return {
    id: caseData.user_id ?? caseData.user?.id,
    name: caseData.user?.full_name || caseData.user?.login || caseData.creator_full_name,
  };
}

export const normalizeDateForInput = (val) => {
  if (!val || val === "—") return DATE_MASK;

  // Если пришло из БД ГГГГ-ММ-ДД
  if (val.includes("-") && val.length === 10) {
    const [y, m, d] = val.split("-");
    return `${d}.${m}.${y}`;
  }
  return val;
};

/** Приводит только полную календарную дату к формату БД */
export const formatToDB = (dateStr) => {
  if (typeof dateStr !== "string") return null;
  const iso = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const local = dateStr.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!iso && !local) return null;
  const [year, month, day] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : [Number(local[3]), Number(local[2]), Number(local[1])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

/** Возвращает текст серверной ошибки вместо массива или объекта FastAPI */
export const formatApiError = (
  error,
  fallback = "Не удалось выполнить запрос",
) => {
  const detail = error?.response?.data?.detail;
  if (typeof detail === "string") return detail || fallback;
  const details = Array.isArray(detail) ? detail : [detail];
  return (
    details
      .map((item) => (typeof item === "string" ? item : item?.msg))
      .filter((message) => typeof message === "string" && message)
      .join("; ") || fallback
  );
};

/** Заполняет количество ручного оборудования для новых записей */
export const withDefaultManualFaultyItems = (items, sections, levels, managedRoles) => {
  const rows = [...(items || [])];
  for (const [role, equipment] of [["component", levels?.lvl3], ["element", levels?.lvl4]]) {
    if (!equipment || managedRoles.includes(role)) continue;
    for (const section of sections) {
      if (!rows.some((item) => item.section === section && item.role === role)) {
        rows.push({ section, role, quantity: 1 });
      }
    }
  }
  return rows;
};

export const getText = (field) => {
  if (!field) return "—";
  let rawText =
    typeof field === "object"
      ? field.name ||
        field.equipment_name ||
        field.locomotive_model_name ||
        field.regional_center_name ||
        "—"
      : field;

  if (typeof rawText === "string") {
    return rawText.replace(/_/g, " ");
  }
  return rawText;
};

// Форматирование имени пользователя -> (Иванов И.И.)
const casePlural = new Intl.PluralRules("ru");
const caseNames = { one: "случай", few: "случая", many: "случаев" };

export const formatCaseCount = (count, grammaticalCase) => {
  const plural = casePlural.select(count);
  const noun = grammaticalCase === "dative"
    ? (plural === "one" ? "случаю" : "случаям")
    : (caseNames[plural] ?? "случаев");
  return `${count} ${noun}`;
};

export const formatFullName = (fullName) => {
  const nameStr = typeof fullName === "object" ? fullName?.name : fullName;

  if (!nameStr || nameStr === "Система" || nameStr === "Не указано")
    return "Система";

  const parts = nameStr.split(" ").filter((p) => p.length > 0);

  // Если хотя бы есть Фамилия и Имя
  if (parts.length >= 2) {
    const lastName = parts[0];
    const firstNameChar = parts[1][0] ? `${parts[1][0]}.` : "";
    const middleNameChar = parts[2] && parts[2][0] ? `${parts[2][0]}.` : "";

    return `${lastName} ${firstNameChar}${middleNameChar}`;
  }

  return parts[0];
};

const nameCollator = new Intl.Collator("ru", {
  numeric: true,
  sensitivity: "base",
});

const optionName = (option) => String(option?.name ?? option ?? "");
const centerNumber = (name) => {
  const match = name.match(/Р\s*Ц[\s_№-]*(\d+)/i);
  return match ? Number(match[1]) : null;
};

/** Сортирует подписи с числами в естественном порядке */
export const sortOptionsByName = (options = []) =>
  [...options].sort((a, b) =>
    nameCollator.compare(optionName(a), optionName(b)),
  );

// Учитывает номер РЦ даже внутри полного названия склада
export const sortRegionalCenterOptions = (options = []) =>
  [...options].sort((a, b) => {
    const aName = optionName(a);
    const bName = optionName(b);
    if (!aName || !bName)
      return Number(Boolean(aName)) - Number(Boolean(bName));

    const aNumber = centerNumber(aName);
    const bNumber = centerNumber(bName);
    if (aNumber !== null && bNumber !== null && aNumber !== bNumber)
      return aNumber - bNumber;
    if ((aNumber === null) !== (bNumber === null))
      return aNumber === null ? 1 : -1;
    return nameCollator.compare(aName, bName);
  });

//Сортирует массив опций так, чтобы выбранные значения были вверху
export const sortOptionsBySelection = (options, selectedValues) => {
  if (!options || !Array.isArray(options) || options.length === 0) return [];
  if (!selectedValues) return options;

  const selectedList = Array.isArray(selectedValues)
    ? selectedValues
    : [selectedValues];

  if (selectedList.length === 0) return options;

  const selectedSet = new Set(selectedList.map(String));

  return [...options].sort((a, b) => {
    const aVal = String(typeof a === "object" ? a.id || a.value : a);
    const bVal = String(typeof b === "object" ? b.id || b.value : b);

    const aSelected = selectedSet.has(aVal);
    const bSelected = selectedSet.has(bVal);

    if (aSelected && !bSelected) return -1;
    if (!aSelected && bSelected) return 1;
    return 0;
  });
};

export const formatEquipmentName = (name, quantity) => {
  if (!name) return "—";
  const cleanName = name.replace(/_/g, " ");
  if (quantity && quantity > 1) {
    return `${cleanName} (${quantity} шт.)`;
  }
  return cleanName;
};

/** Показывает номера вагонов без повторения подписи поля */
export const formatWagonNumbers = (names = []) =>
  (names || [])
    .map((name) =>
      String(name)
        .replace(/^вагон\s*№?\s*/iu, "")
        .trim(),
    )
    .join(", ") || "—";

/** Показывает б/н для пустого заводского номера */
export const formatSerialNumber = (value) =>
  String(value ?? "").trim() || "б/н";

/** Выбирает подпись номера по уровню заменяемого оборудования */
export const replacementSerialLabel = (repairTypeId, element = false) =>
  element || Number(repairTypeId) === 3
    ? REPAIR_FIELDS_LABELS.element_serial_number
    : Number(repairTypeId) === 1
      ? REPAIR_FIELDS_LABELS.equipment_serial_number
      : REPAIR_FIELDS_LABELS.component_serial_number;

export function passportNodeSubtitle(node) {
  return node
    ? `${node.tree_name || node.full_name} · № ${node.serial_number || "—"}`
    : null;
}
