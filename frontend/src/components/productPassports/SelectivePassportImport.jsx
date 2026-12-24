import { FEEDBACK_LABELS, PASSPORT_LABELS, REPAIR_FIELDS_LABELS } from "../../constants/labels";
import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import api from "../../api/api";
import { useToast } from "../../hooks/useToast";
import { formatApiError } from "../../utils/formatters";
import { SelectField } from "../inputs/index.jsx";
import { PassportDialog } from "./PassportDialog";

const importPath = "/product-passports/selective-import";

export function SelectivePassportImportButton({ direction, buttonClassName }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={buttonClassName} onClick={() => setOpen(true)}>
        <Download className="h-4 w-4" aria-hidden="true" />
        {PASSPORT_LABELS.selectiveImport}
      </button>
      {open && <SelectivePassportImport direction={direction} onClose={() => setOpen(false)} />}
    </>
  );
}

function SelectivePassportImport({ direction, onClose }) {
  const [modelId, setModelId] = useState(null);
  const [rootCode, setRootCode] = useState(null);
  const queryClient = useQueryClient();
  const { showSuccess } = useToast();
  const candidateKey = ["selective-passport-candidates", direction, modelId];

  const models = useQuery({
    queryKey: ["selective-passport-models", direction],
    queryFn: async () => (await api.get(`${importPath}/models`, { params: { direction } })).data,
  });
  const candidates = useQuery({
    queryKey: candidateKey,
    queryFn: async ({ signal }) => (await api.get(`${importPath}/candidates`, {
      params: { direction, model_id: modelId },
      signal,
    })).data,
    enabled: Boolean(modelId),
  });
  const upload = useMutation({
    mutationFn: () => api.post(importPath, {
      direction, model_id: modelId, root_code: rootCode,
    }),
    onSuccess: () => {
      for (const queryKey of [
        ["selective-passport-candidates", direction], ["product-passports"],
        ["train-passports"], ["references", "locomotive-numbers"],
      ]) {
        queryClient.invalidateQueries({ queryKey });
      }
      showSuccess("Паспорт загружен");
      onClose();
    },
    onError: (error) => {
      if (error.response?.status === 409) {
        setRootCode(null);
        queryClient.invalidateQueries({ queryKey: candidateKey });
      }
    },
  });
  const selected = candidates.data?.some(({ root_code }) => root_code === rootCode);

  return (
    <PassportDialog title={PASSPORT_LABELS.selectiveImport} onClose={onClose} closeDisabled={upload.isPending}>
      <form className="space-y-4 px-5 pt-2 pb-5" onSubmit={(event) => {
        event.preventDefault();
        if (selected && !upload.isPending && !candidates.isFetching && !candidates.isError) upload.mutate();
      }}>
        <SelectField
          label={direction === "train" ? "Модель электропоезда" : REPAIR_FIELDS_LABELS.locomotive_model}
          value={modelId}
          options={models.data}
          placeholder={models.isPending ? "Загрузка моделей…" : "Выберите модель"}
          disabled={models.isPending || models.isError || upload.isPending}
          isEditing
          onChange={(value) => {
            setModelId(value);
            setRootCode(null);
            upload.reset();
          }}
        />
        {models.isError && <p role="alert" className="text-sm text-red-600">{PASSPORT_LABELS.modelsLoadError}</p>}
        {modelId && (candidates.isFetching ? (
          <p role="status" className="text-sm text-slate-500">Загрузка списка из Омеги…</p>
        ) : candidates.isError ? (
          <p role="alert" className="text-sm text-red-600">
            {formatApiError(candidates.error, "Не удалось загрузить список паспортов")}
          </p>
        ) : candidates.data?.length ? (
          <fieldset disabled={upload.isPending} className="max-h-64 space-y-1 overflow-y-auto">
            <legend className="mb-1 text-sm font-medium">Доступные паспорта</legend>
            {candidates.data.map(({ root_code, omega_name }) => (
              <label key={root_code} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-slate-50">
                <input type="radio" name="passport" checked={rootCode === root_code} onChange={() => {
                  setRootCode(root_code);
                  upload.reset();
                }} />
                {omega_name}
              </label>
            ))}
          </fieldset>
        ) : (
          <p role="status" className="text-sm text-slate-500">Нет доступных паспортов для загрузки</p>
        ))}
        {upload.isError && (
          <p role="alert" className="text-sm text-red-600">
            {formatApiError(upload.error, "Не удалось загрузить паспорт")}
          </p>
        )}
        <div className="flex justify-end">
          <button type="submit"
            disabled={!selected || candidates.isFetching || candidates.isError || upload.isPending}
            className="flex items-center gap-2 rounded-lg bg-[#245BC5] px-4 py-2 text-sm font-medium text-white hover:bg-[#1D4CA8] disabled:opacity-50">
            {upload.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {upload.isPending ? FEEDBACK_LABELS.loading : "Загрузить"}
          </button>
        </div>
      </form>
    </PassportDialog>
  );
}
