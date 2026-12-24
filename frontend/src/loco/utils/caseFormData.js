import { formatToDB } from "../../utils/formatters";

/** Сбрасывает паспортный выбор при смене области или завершённой даты акта */
const hasPassportScopeChanged = (previous, field, value) => {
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
const manualFaultyItemsOnScopeChange = (previous, field, value, relatedFields) => {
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

export const getLocoSupplierPreviewInput = (form) => ({
  equipment_id: form?.element_equipment_id || form?.component_equipment_id || null,
  locomotive_number: form?.locomotive_number ?? null,
  locomotive_model_id: form?.locomotive_model_id ?? null,
});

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

// Конвертация данных случая в форму редактирования
export const convertCaseToFormData = (caseData) => {
  if (!caseData) return null;

  const form = {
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
  form._supplier_preview = { key: JSON.stringify(getLocoSupplierPreviewInput(form)) };
  return form;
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

export function updateCaseField(prev, field, value, relatedFields) {
  const scopeChanged = hasPassportScopeChanged(prev, field, value);
  return {
    ...prev,
    ...(scopeChanged
      ? {
          passport_links: [],
          replacement_items: [],
          _passport_status: "loading",
        }
      : {}),
    ...relatedFields,
    [field]: value,
    ...manualFaultyItemsOnScopeChange(prev, field, value, relatedFields),
  };
}

/** Текущий предпросмотр относится только к сохранённому выбору */
export function getCurrentSupplierPreview(form) {
  const preview = form?._supplier_preview;
  return preview && preview.key === JSON.stringify(getLocoSupplierPreviewInput(form))
    ? preview
    : null;
}
