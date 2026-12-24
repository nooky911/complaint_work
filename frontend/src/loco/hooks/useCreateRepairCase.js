import { usePendingCaseFiles } from "../../hooks/usePendingCaseFiles";
import { useState, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { canAssignCaseOwner } from "../../utils/userSections";
import api from "../../api/api";
import { useSupplierPreview } from "./useSupplierPreview";
import {
  formatApiError,
  withDefaultManualFaultyItems,
} from "../../utils/formatters";
import {
  getInitialCaseData,
  applyLocoEquipmentSelection,
  updateCaseField,
  normalizeInstalledSerials,
} from "../utils/caseFormData";
import { useCaseValidation } from "../../hooks/useCaseValidation";
import { useFormReferences } from "../../hooks/api/index";
import { useLocomotiveNumbers } from "../../hooks/api/useReferencesApi";
import { activeSections } from "../../constants/sections_mask";
import { logger } from "../../utils/logger";

/** Управляет заполнением и сохранением нового случая */
export const useCreateRepairCase = (onSuccess, currentUser) => {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const savedCaseId = useRef(null);
  const [attachmentError, setAttachmentError] = useState("");
  const { pendingFiles, addPendingFiles, addPendingLink, removePendingFile, uploadPending } = usePendingCaseFiles();
  const [uploading, setUploading] = useState(false);

  const [formData, setFormData] = useState({
    ...getInitialCaseData(),
    user_id: null,
  });

  const [faultyHierarchy, setFaultyHierarchy] = useState(null);
  const [showError, setShowError] = useState(false);
  const [serverError, setServerError] = useState({ show: false, message: "" });

  const {
    data: referencesData,
    isLoading: loading,
    error: referencesError,
  } = useFormReferences(currentUser?.role);

  const locomotiveSelection = useLocomotiveNumbers(
    formData.locomotive_model_id,
    formData.locomotive_number || "",
    !!formData.locomotive_number,
  );
  const validation = useCaseValidation(
    formData,
    faultyHierarchy,
    referencesData?.equipment || [],
    locomotiveSelection,
  );

  // Обработка ошибок
  useEffect(() => {
    if (referencesError) {
      logger.error("Ошибка загрузки справочников:", referencesError);
    }
  }, [referencesError]);

  useEffect(() => {
    if (canAssignCaseOwner(currentUser, "loco") && formData.user_id === null) {
      setFormData((prev) => ({
        ...prev,
        user_id: currentUser.id,
      }));
    }
  }, [currentUser, formData.user_id]);

  const updateField = (field, value, relatedFields = {}) => {
    setFormData((prev) => {
      return updateCaseField(prev, field, value, relatedFields);
    });
  };

  const updateTtnField = (field, value) => {
    setFormData((prev) => ({
      ...prev,
      waybill_doc: { ...prev.waybill_doc, [field]: value },
    }));
  };

  const updateWarrantyField = (field, value) => {
    setFormData((prev) => ({
      ...prev,
      warranty_work: { ...prev.warranty_work, [field]: value },
    }));
  };

  useSupplierPreview(formData, setFormData);

  const handleEquipmentSelect = (data) => {
    setFaultyHierarchy(data);
    setFormData((prev) => applyLocoEquipmentSelection(prev, data));
  };

  const createCase = async () => {
    const payload = normalizeInstalledSerials(formData);
    const levels = faultyHierarchy?.fullHierarchy;
    const managedRoles = formData.passport_id ? formData._passport_required_roles || [] : [];
    const manualItems = withDefaultManualFaultyItems(
      payload.manual_faulty_items,
      activeSections(payload.section_mask).map(({ bit }) => bit),
      levels,
      managedRoles,
    );
    if (manualItems.length) payload.manual_faulty_items = manualItems;
    delete payload.locomotive_identity_locked;
    Object.keys(payload)
      .filter((k) => k.startsWith("_"))
      .forEach((k) => delete payload[k]);
    const response = await api.post("/cases/", payload);
    return response.data.id;
  };

  const handleCreate = async () => {
    if (submitting.current) return;
    if (!savedCaseId.current && validation.hasErrors) {
      setShowError(true);
      return;
    }

    submitting.current = true;
    setSaving(true);
    try {
      if (!savedCaseId.current) {
        savedCaseId.current = await createCase();
        void queryClient.invalidateQueries({ queryKey: ["cases"] });
      }

      if (pendingFiles.length > 0) {
        setUploading(true);
        try {
          await uploadPending(savedCaseId.current);
        } catch (error) {
          setAttachmentError(formatApiError(error, "Не все вложения удалось сохранить."));
          return;
        }
      }

      setShowError(false);
      onSuccess();
    } catch (error) {
      if (error.response?.status === 409) {
        setServerError({
          show: true,
          message: formatApiError(
            error,
            "Этот случай уже имеется в базе. Проверьте список записей",
          ),
        });
      } else {
        setServerError({
          show: true,
          message: formatApiError(error, "Не удалось сохранить данные"),
        });
      }
    } finally {
      submitting.current = false;
      setSaving(false);
      setUploading(false);
    }
  };

  return {
    loading,
    saving,
    users: referencesData?.users || [],
    formData,
    references: referencesData?.references,
    allEquipment: referencesData?.equipment || [],
    faultyHierarchy,
    validation,
    showError,
    serverError,
    pendingFiles,
    attachmentError,
    uploading,
    addPendingFiles,
    removePendingFile,
    handleCreate,
    setShowError,
    updateField,
    updateTtnField,
    updateWarrantyField,
    handleEquipmentSelect,
    addPendingLink,
    closeServerError: () => setServerError({ show: false, message: "" }),
  };
};
