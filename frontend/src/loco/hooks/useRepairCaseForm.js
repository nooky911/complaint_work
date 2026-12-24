import { useCaseLease } from "../../hooks/useCaseLease";
import { useState } from "react";
import { useLockCase, useUnlockCase } from "../../hooks/api/useCasesApi";
import {
  convertCaseToFormData,
  applyLocoEquipmentSelection,
  updateCaseField,
  normalizeInstalledSerials,
} from "../utils/caseFormData";
import { useToast } from "../../hooks/useToast";

import api from "../../api/api";
import { useSupplierPreview } from "./useSupplierPreview";
import { formatFullName, formatApiError, withDefaultManualFaultyItems } from "../../utils/formatters";
import { useCaseValidation } from "../../hooks/useCaseValidation";
import { useLocomotiveNumbers } from "../../hooks/api/useReferencesApi";
import { activeSections } from "../../constants/sections_mask";
import { getEquipmentPath } from "../../utils/equipmentHierarchy";

/** Управляет редактированием и сохранением случая */
export const useRepairCaseForm = (repairCase, onUpdate, currentUser) => {
  const lockMutation = useLockCase();
  const unlockMutation = useUnlockCase();
  const { showError: showToastError } = useToast();

  const [isEditing, setIsEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const lease = useCaseLease({
    caseId: repairCase.id,
    editing: isEditing,
    saving,
    lockPath: `/cases/${repairCase.id}/lock`,
    heartbeatPath: `/cases/${repairCase.id}/lock/heartbeat`,
    unlockPath: `/cases/${repairCase.id}/unlock`,
    onError: (error) => {
      if (error.response?.status === 423)
        showToastError(
          "Блокировка редактирования потеряна",
          "Введённые данные остались в форме. При сохранении доступ будет проверен повторно.",
        );
    },
  });

  const [showError, setShowError] = useState(false);

  const [editData, setEditData] = useState(null);
  const [references, setReferences] = useState(null);
  const [allEquipment, setAllEquipment] = useState([]);
  const [users, setUsers] = useState([]);
  const [faultyHierarchy, setFaultyHierarchy] = useState(null);

  const locomotiveSelection = useLocomotiveNumbers(
    editData?.locomotive_model_id,
    editData?.locomotive_number || "",
    isEditing &&
      !!editData?.locomotive_number &&
      !editData?.locomotive_identity_locked,
  );
  const validation = useCaseValidation(
    editData,
    faultyHierarchy,
    allEquipment,
    locomotiveSelection,
  );

  useSupplierPreview(editData, setEditData, isEditing);

  const unlock = async () => {
    const headers = lease.finish();
    if (headers) await unlockMutation.mutateAsync({ caseId: repairCase.id, headers });
  };

  const handleEditClick = async () => {
    setLoading(true);
    setShowError(false);
    try {
      let freshCase;
      // Пытаемся заблокировать случай
      try {
        freshCase = await lease.acquire((headers) =>
          lockMutation.mutateAsync({ caseId: repairCase.id, headers }),
        );
        if (!freshCase) return;
      } catch (lockError) {
        console.error("Lock error:", lockError);
        const lockerName = lockError.response?.data?.detail;
        if (lockError.response?.status === 423 && lockerName) {
          showToastError(
            "Случай заблокирован",
            lockerName.startsWith("Случай ")
              ? lockerName
              : `Случай сейчас редактирует ${formatFullName(lockerName)}`,
          );
        }
        setLoading(false);
        return;
      }

      // Загружаем справочники
      const [refsRes, equipRes] = await Promise.all([
        api.get("/references/case-form"),
        api.get("/equipment/equipment-all-flat"),
      ]);

      const allEquip = equipRes.data;
      const equipMap = new Map(allEquip.map((i) => [i.id, i]));
      setReferences(refsRes.data);
      setAllEquipment(allEquip);

      // Загружаем пользователей, только если superadmin
      if (currentUser?.role === "superadmin") {
        try {
          const usersRes = await api.get("/users/");
          setUsers(usersRes.data || []);
        } catch (err) {
          console.warn("Не удалось загрузить пользователей:", err);
          setUsers([]);
        }
      }

      const targetId =
        freshCase.element_equipment?.id || freshCase.component_equipment?.id;

      if (targetId) {
        const currentLevels = {
          lvl0: null,
          lvl1: null,
          lvl2: null,
          lvl3: null,
          lvl4: null,
        };
        getEquipmentPath(targetId, equipMap)
          .slice(0, 5)
          .forEach((item, depth) => {
            currentLevels[`lvl${depth}`] = item.id;
          });

        setFaultyHierarchy({
          component: freshCase.component_equipment?.id,
          element: freshCase.element_equipment?.id,
          fullHierarchy: currentLevels,
        });
      }

      setEditData(convertCaseToFormData(freshCase));
      setIsEditing(true);
    } catch (error) {
      await unlock().catch(() => {});
      console.error("Ошибка в handleEditClick:", error);
      showToastError("Ошибка", "Произошла ошибка при загрузке данных");
    } finally {
      setLoading(false);
    }
  };

  const updateField = (field, value, relatedFields = {}) => {
    setEditData((prev) => {
      const identityFields = [
        "locomotive_model_id",
        "locomotive_number",
        "section_mask",
        "passport_id",
      ];
      if (
        prev?.locomotive_identity_locked &&
        (identityFields.includes(field) ||
          identityFields.some((key) => key in relatedFields))
      )
        return prev;
      const ttnFields = [
        "ttn_replacement",
        "ttn_replacement_date",
        "ttn_from_rc",
        "ttn_from_rc_date",
        "ttn_to_supplier",
        "ttn_to_supplier_date",
        "to_supplier_provider_id",
        "ttn_from_supplier",
        "ttn_from_supplier_date",
        "from_supplier_provider_id",
      ];

      if (ttnFields.includes(field)) {
        return {
          ...prev,
          waybill_doc: {
            ...prev.waybill_doc,
            [field]: value,
          },
        };
      }

      return updateCaseField(prev, field, value, relatedFields);
    });
  };

  const updateWarrantyField = (field, value) => {
    setEditData((prev) => ({
      ...prev,
      warranty_work: { ...prev.warranty_work, [field]: value },
    }));
  };

  const handleEquipmentSelect = (data) => {
    setFaultyHierarchy(data);
    setEditData((prev) => applyLocoEquipmentSelection(prev, data));
  };

  const handleSave = async (notesPayload) => {
    if (validation.hasErrors) {
      setShowError(true);
      return false;
    }

    setSaving(true);
    try {
      const cleanedData = { ...editData };

      if (currentUser?.role !== "superadmin") {
        delete cleanedData.user_id;
      }

      const passportLinks = cleanedData.passport_links || [];
      const manualRows = cleanedData.manual_faulty_items || [];
      if (manualRows.length && (!cleanedData.passport_id || cleanedData._passport_status === "ready")) {
        // Дополняем только роли, уже расписанные по секциям: старые общие сведения не переносим.
        const manualRoles = new Set(manualRows.map(({ role }) => role));
        const requiredRoles = cleanedData.passport_id ? cleanedData._passport_required_roles || [] : [];
        cleanedData.manual_faulty_items = withDefaultManualFaultyItems(
          manualRows,
          activeSections(cleanedData.section_mask).map(({ bit }) => bit),
          {
            lvl3: manualRoles.has("component") && cleanedData.component_equipment_id,
            lvl4: manualRoles.has("element") && cleanedData.element_equipment_id,
          },
          [...requiredRoles, ...passportLinks.map(({ role }) => role)],
        );
      }

      const installedNodes = new Set((cleanedData.replacement_items || []).map(({ node_id }) => node_id));
      const passportReplacementRoles = new Set(
        passportLinks.filter(({ node_id }) => installedNodes.has(node_id)).map(({ role }) => role),
      );
      const quantityMap = [
        { qtyField: "component_quantity", idField: "component_equipment_id" },
        { qtyField: "element_quantity", idField: "element_equipment_id" },
        {
          qtyField: "new_component_quantity",
          idField: "new_component_equipment_id",
          installedRole: "component",
        },
        {
          qtyField: "new_element_quantity",
          idField: "new_element_equipment_id",
          installedRole: "element",
        },
      ];

      quantityMap.forEach(({ qtyField, idField, installedRole }) => {
        // У разных паспортных типов нет единого ID, но число экземпляров остаётся.
        if (passportReplacementRoles.has(installedRole)) return;
        if (qtyField in cleanedData) {
          const val = cleanedData[qtyField];
          const hasEquipment = !!cleanedData[idField];

          if (!hasEquipment) {
            cleanedData[qtyField] = null;
          } else {
            if (
              val === "" ||
              val === null ||
              val === undefined ||
              isNaN(Number(val)) ||
              Number(val) < 1
            ) {
              cleanedData[qtyField] = 1;
            } else {
              cleanedData[qtyField] = Number(val);
            }
          }
        }
      });

      const idFields = [
        "repair_type_id",
        "performed_by_id",
        "equipment_owner_id",
        "destination_id",
        "new_component_equipment_id",
        "new_element_equipment_id",
        "regional_center_id",
        "locomotive_model_id",
        "fault_discovered_at_id",
        "malfunction_id",
        "supplier_id",
        "to_supplier_provider_id",
        "from_supplier_provider_id",
      ];

      const warrantyIdFields = [
        "notification_summary_id",
        "response_summary_id",
        "decision_summary_id",
        "research_status_id",
        "investigation_reason_id",
      ];

      const normalizeFields = (obj) =>
        Object.fromEntries(
          Object.entries(obj).map(([key, value]) => {
            if (
              (idFields.includes(key) ||
                warrantyIdFields.includes(key) ||
                key.includes("date")) &&
              (value === "" ||
                value === undefined ||
                (typeof value === "string" && value.includes("_")))
            ) {
              return [key, null];
            }
            return [key, value];
          }),
        );

      const normalizeCase = (data) => {
        const normalized = normalizeFields(data);
        for (const key of ["warranty_work", "waybill_doc"]) {
          if (data[key]) normalized[key] = normalizeFields(data[key]);
        }
        return normalized;
      };

      // Пустая строка и null — одна и та же незаполненная дата при сравнении.
      const initialData = normalizeCase(convertCaseToFormData(repairCase));
      const currentData = normalizeCase(cleanedData);
      const payload = normalizeInstalledSerials(
        getDirtyValues(initialData, currentData),
        currentData,
      );
      delete payload.locomotive_identity_locked;
      delete payload.id;
      Object.keys(payload)
        .filter((k) => k.startsWith("_"))
        .forEach((k) => delete payload[k]);

      // Расхождение с предпросмотром требует сохранения, поставщика вычисляет сервер
      const refreshSupplier = "supplier_id" in payload;
      delete payload.supplier_id;
      Object.assign(payload, notesPayload);
      if (!refreshSupplier && Object.keys(payload).length === 0) {
        await handleCancelEdit();
        return true;
      }

      payload.expected_revision = editData.expected_revision;
      await onUpdate(payload, await lease.forSave());
      lease.finish();

      setIsEditing(false);
      setEditData(null);
      setShowError(false);
      return true;
    } catch (error) {
      console.error("Ошибка при сохранении случая:", error);

      if (error.response?.status === 409) {
        showToastError(
          "Конфликт",
          formatApiError(error, "Случай изменён. Обновите данные"),
        );
      } else {
        const message = formatApiError(error, "Не удалось сохранить данные");

        showToastError("Ошибка сохранения", message);
      }
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleCancelEdit = async () => {
    try {
      await unlock();
    } catch (err) {
      console.error("Ошибка при снятии блокировки:", err);
    }
    setIsEditing(false);
    setEditData(null);
    setShowError(false);
  };

  const getDirtyValues = (initial, current) => {
    let dirty = {};
    if (!initial || !current) return current;

    Object.keys(current).forEach((key) => {
      const curVal = current[key];
      const initVal = initial[key];

      if (Array.isArray(curVal)) {
        /** Приводит выбранные экземпляры к виду для сравнения изменений */
        const canonical = (rows) =>
          (rows || []).map((row) =>
            key === "passport_links"
              ? {
                  node_id: row.node_id,
                  role: row.role,
                  parent_node_id: row.parent_node_id || null,
                }
              : key === "replacement_items"
                ? {
                    node_id: row.node_id,
                    equipment_id: row.equipment_id,
                    serial_number: row.serial_number || null,
                    manufacture_date_text: row.manufacture_date_text || null,
                  }
                : row,
          );
        if (
          JSON.stringify(canonical(curVal)) !==
          JSON.stringify(canonical(initVal))
        )
          dirty[key] = curVal;
      } else if (curVal && typeof curVal === "object") {
        const diff = getDirtyValues(initVal || {}, curVal);
        if (Object.keys(diff).length > 0) {
          dirty[key] = diff;
        }
      } else if (curVal !== initVal) {
        dirty[key] = curVal;
      }
    });

    return dirty;
  };

  return {
    isEditing,
    loading,
    saving,
    editData,
    references,
    allEquipment,
    users,
    faultyHierarchy,
    validation,
    showError,
    setShowError,
    isSaveDisabled: false,
    handleEditClick,
    handleCancelEdit,
    handleSave,
    updateField,
    updateWarrantyField,
    handleEquipmentSelect,
  };
};
