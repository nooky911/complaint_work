import { useEffect } from "react";
import api from "../../api/api";
import { getLocoSupplierPreviewInput } from "../utils/caseFormData";
import { logger } from "../../utils/logger";

/** Показывает поставщика только для актуального выбора в локомотивной форме. */
export function useSupplierPreview(form, setForm, enabled = true) {
  const input = getLocoSupplierPreviewInput(form);
  const { equipment_id, locomotive_number, locomotive_model_id } = input;
  const previewKey = JSON.stringify(input);
  const active = enabled && form != null;

  useEffect(() => {
    if (!active) return;

    const controller = new AbortController();
    const updateSupplier = (supplierId) => {
      if (controller.signal.aborted) return;
      setForm((current) => {
        if (
          !current ||
          controller.signal.aborted ||
          JSON.stringify(getLocoSupplierPreviewInput(current)) !== previewKey
        ) {
          return current;
        }
        const previewCurrent = current._supplier_preview?.key === previewKey;
        if (supplierId === undefined) {
          // При сбое сохраняем ранее подтверждённое значение для того же выбора.
          return previewCurrent
            ? current
            : { ...current, _supplier_preview: { key: previewKey, failed: true } };
        }
        if (previewCurrent && !current._supplier_preview.failed && current.supplier_id === supplierId) {
          return current;
        }
        return { ...current, supplier_id: supplierId, _supplier_preview: { key: previewKey } };
      });
    };

    const timer = setTimeout(async () => {
      if (!equipment_id) {
        updateSupplier(null);
        return;
      }
      try {
        const { data } = await api.post(
          "/cases/resolve-supplier-preview",
          { equipment_id, locomotive_number, locomotive_model_id },
          { signal: controller.signal },
        );
        updateSupplier(data.supplier_id === "None" ? null : data.supplier_id || null);
      } catch (error) {
        if (!controller.signal.aborted) {
          logger.error("Ошибка при расчёте поставщика:", error);
          updateSupplier(undefined);
        }
      }
    }, 400);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [active, equipment_id, locomotive_model_id, locomotive_number, previewKey, setForm]);
}
