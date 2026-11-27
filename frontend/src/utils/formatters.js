import { REPAIR_FIELDS_LABELS } from "../constants/labels";
import { SECTIONS_CONFIG } from "../constants/sections_mask";

export const DATE_MASK = "__.__.____";

export const formatSectionMask = (mask) => {
  if (!mask || typeof mask !== "number") return "—";

  const active = SECTIONS_CONFIG.filter((s) => mask & s.bit).map(
    (s) => s.label,
  );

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

/** Сбрасывает паспортный выбор при смене области или завершённой даты акта */
export const hasPassportScopeChanged = (previous, field, value) => {
  if (field === "fault_date") {
    const nextDate = formatToDB(value);
    return !!nextDate && nextDate !== formatToDB(previous?.fault_date);
  }
  return (
    [
      "passport_id",
      "locomotive_model_id",
      "locomotive_number",
      "section_mask",
      "component_equipment_id",
      "element_equipment_id",
    ].includes(field) && previous?.[field] !== value
  );
};

/** Оставляет ручные данные в выбранных секциях текущего локомотива */
export const manualFaultyItemsOnScopeChange = (previous, field, value, relatedFields) => {
  if (["locomotive_model_id", "locomotive_number", "passport_id"].includes(field) &&
      previous[field] !== value) {
    return { manual_faulty_items: [] };
  }
  if (field !== "section_mask" && !("section_mask" in relatedFields)) return {};
  const mask = field === "section_mask" ? value : relatedFields.section_mask;
  return {
    manual_faulty_items: (previous.manual_faulty_items || []).filter(
      ({ section }) => section & mask,
    ),
  };
};

/** Сохраняет паспортные номера компонента при смене только его элемента */
export const applyLocoEquipmentSelection = (previous, { component, element }) => ({
  ...previous,
  component_equipment_id: component,
  element_equipment_id: element,
  malfunction_id: null,
  manual_faulty_items: (previous.manual_faulty_items || []).filter(({ role }) =>
    role === "component"
      ? previous.component_equipment_id === component
      : previous.component_equipment_id === component && previous.element_equipment_id === element,
  ),
  passport_links:
    component && previous.component_equipment_id === component
      ? (previous.passport_links || []).filter((link) => link.role === "component")
      : [],
  replacement_items: [],
  _passport_status: "loading",
});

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

/** Подставляет б/н в пустые номера установленного оборудования перед отправкой */
export const normalizeInstalledSerials = (data, current = data) => {
  const normalized = { ...data };
  for (const role of ["component", "element"]) {
    const field = `${role}_serial_number_new`;
    const idField = `new_${role}_equipment_id`;
    const equipmentId = idField in data ? data[idField] : current[idField];
    if (equipmentId && (field in data || idField in data)) {
      const value = field in data ? data[field] : current[field];
      normalized[field] = String(value ?? "").trim() || "б/н";
    }
  }
  if (Array.isArray(data.replacement_items)) {
    normalized.replacement_items = data.replacement_items.map((item) => ({
      ...item,
      serial_number: String(item.serial_number ?? "").trim() || "б/н",
    }));
  }
  return normalized;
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

// Конвертация данных случая в форму редактирования
export const convertCaseToFormData = (caseData) => {
  if (!caseData) return null;

  return {
    id: caseData.id,
    expected_revision: caseData.revision,
    manual_faulty_items: caseData.manual_faulty_items || [],
    passport_links: caseData.passport_links || [],
    replacement_items: caseData.replacement_items || [],
    // Основные поля
    fault_date: caseData.fault_date,
    section_mask: caseData.section_mask,
    locomotive_number: caseData.locomotive_number,
    passport_id: caseData.passport_id ?? null,
    locomotive_identity_locked: !!caseData.locomotive_identity_locked,
    mileage: caseData.mileage,
    supplier: caseData.supplier || null,

    // Количества
    component_quantity: caseData.component_quantity,
    element_quantity: caseData.element_quantity,
    new_component_quantity: caseData.new_component_quantity,
    new_element_quantity: caseData.new_element_quantity,

    // Серийные номера и даты
    component_serial_number_old: caseData.component_serial_number_old,
    component_manufacture_date_old: caseData.component_manufacture_date_old,
    element_serial_number_old: caseData.element_serial_number_old,
    element_manufacture_date_old: caseData.element_manufacture_date_old,
    component_serial_number_new: caseData.component_serial_number_new || "",
    component_manufacture_date_new:
      caseData.component_manufacture_date_new || "",
    element_serial_number_new: caseData.element_serial_number_new || "",
    element_manufacture_date_new: caseData.element_manufacture_date_new || "",

    // ID полей
    regional_center_id: caseData.regional_center?.id,
    locomotive_model_id: caseData.locomotive_model?.id,
    fault_discovered_at_id: caseData.fault_discovered_at?.id,
    malfunction_id: caseData.malfunction?.id,
    repair_type_id: caseData.repair_type?.id,
    performed_by_id: caseData.performed_by?.id,
    equipment_owner_id: caseData.equipment_owner?.id,
    destination_id: caseData.destination?.id,
    supplier_id: caseData.supplier?.id || null,

    // Оборудование
    component_equipment_id: caseData.component_equipment?.id || null,
    element_equipment_id: caseData.element_equipment?.id || null,
    new_component_equipment_id: caseData.new_component_equipment?.id || "",
    new_element_equipment_id: caseData.new_element_equipment?.id || "",

    // Примечание
    notes: caseData.notes,

    // Владелец случая
    user_id: caseData.user_id,

    // Рекламационная работа
    warranty_work: caseData.warranty_work
      ? {
          notification_number: caseData.warranty_work.notification_number,
          notification_date: caseData.warranty_work.notification_date,
          notification_summary_id:
            caseData.warranty_work.notification_summary?.id,
          re_notification_number: caseData.warranty_work.re_notification_number,
          re_notification_date: caseData.warranty_work.re_notification_date,
          response_letter_number: caseData.warranty_work.response_letter_number,
          response_letter_date: caseData.warranty_work.response_letter_date,
          response_summary_id: caseData.warranty_work.response_summary?.id,
          claim_act_number: caseData.warranty_work.claim_act_number,
          claim_act_date: caseData.warranty_work.claim_act_date,
          work_completion_act_number:
            caseData.warranty_work.work_completion_act_number,
          work_completion_act_date:
            caseData.warranty_work.work_completion_act_date,
          decision_summary_id: caseData.warranty_work.decision_summary?.id,
          research_status_id: caseData.warranty_work.research_status?.id,
          investigation_reason_id:
            caseData.warranty_work.investigation_reason?.id,
          research_document: caseData.warranty_work.research_document,
        }
      : null,

    // Накладная
    waybill_doc: caseData.waybill_doc
      ? {
          ttn_replacement: caseData.waybill_doc.ttn_replacement,
          ttn_replacement_date: caseData.waybill_doc.ttn_replacement_date,
          ttn_from_rc: caseData.waybill_doc.ttn_from_rc,
          ttn_from_rc_date: caseData.waybill_doc.ttn_from_rc_date,
          ttn_to_supplier: caseData.waybill_doc.ttn_to_supplier,
          ttn_to_supplier_date: caseData.waybill_doc.ttn_to_supplier_date,
          to_supplier_provider_id:
            caseData.waybill_doc.to_supplier_provider?.id ||
            caseData.waybill_doc.to_supplier_provider_id,
          ttn_from_supplier: caseData.waybill_doc.ttn_from_supplier,
          ttn_from_supplier_date: caseData.waybill_doc.ttn_from_supplier_date,
          from_supplier_provider_id:
            caseData.waybill_doc.from_supplier_provider?.id ||
            caseData.waybill_doc.from_supplier_provider_id,
        }
      : null,
  };
};

export const getInitialCaseData = () => ({
  // 1. Основные поля
  fault_date: null,
  section_mask: null,
  locomotive_number: "",
  passport_id: null,
  locomotive_identity_locked: false,
  mileage: null,

  // 2. Количества
  component_quantity: 1,
  element_quantity: null,
  new_component_quantity: null,
  new_element_quantity: null,

  // 3. Старое оборудование
  component_serial_number_old: "",
  component_manufacture_date_old: null,
  element_serial_number_old: "",
  element_manufacture_date_old: null,

  // 4. ID связей (для Select-ов)
  regional_center_id: null,
  locomotive_model_id: null,
  fault_discovered_at_id: null,
  malfunction_id: null,
  repair_type_id: null,
  performed_by_id: null,
  equipment_owner_id: null,
  destination_id: null,
  supplier_id: null,

  // 5. Оборудование (ID)
  component_equipment_id: null,
  element_equipment_id: null,
  new_component_equipment_id: null,
  new_element_equipment_id: null,

  // 6. Новое оборудование (для блоков замены)
  component_serial_number_new: "",
  component_manufacture_date_new: null,
  element_serial_number_new: "",
  element_manufacture_date_new: null,

  notes: "",

  // 7. Гарантийка
  warranty_work: {
    notification_number: "",
    notification_date: null,
    notification_summary_id: null,
    re_notification_number: "",
    re_notification_date: null,
    response_letter_number: "",
    response_letter_date: null,
    response_summary_id: null,
    claim_act_number: "",
    claim_act_date: null,
    work_completion_act_number: "",
    work_completion_act_date: null,
    decision_summary_id: null,
  },

  // 8. ТТН
  waybill_doc: {
    ttn_replacement: null,
    ttn_replacement_date: null,
    ttn_from_rc: null,
    ttn_from_rc_date: null,
    ttn_to_supplier: null,
    ttn_to_supplier_date: null,
    to_supplier_provider_id: null,
    ttn_from_supplier: null,
    ttn_from_supplier_date: null,
    from_supplier_provider_id: null,
  },
});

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
