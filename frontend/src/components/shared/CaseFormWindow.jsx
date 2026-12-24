import { refreshCaseControl, useCaseControl } from "../../hooks/api/useCaseControl";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "../../api/api";
import { useAuth } from "../../context/AuthContext";
import { Tooltip } from "../../utils/Tooltip";
import { shakeInvalidFields } from "../../utils/fieldValidationFeedback";
import { ACTION_LABELS, CASE_NOTES_LABELS, DOCUMENT_LABELS } from "../../constants/labels";
import { Save, Edit, Trash2 } from "lucide-react";

/** Общее окно существующей формы локомотивного и поездного случая */
export function CaseFormWindow({ children, overlays, label = "Случай" }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      {overlays}
      <div
        data-case-window
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="relative flex max-h-[95vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
      >
        {children}
      </div>
    </div>
  );
}

export function DeleteCaseButton({ caseId, disabled, onClick, className = "" }) {
  const { user } = useAuth();
  const { data, isError } = useQuery({
    queryKey: ["case-tasks", user?.id, caseId, "deletion-block"],
    enabled: user?.id != null && caseId != null,
    queryFn: async ({ signal }) =>
      (await api.get(`/users/me/case-notes/${caseId}/deletion-block`, { signal })).data,
    refetchInterval: 5_000,
  });
  const reason = data?.reason ?? (isError ? "Не удалось проверить возможность удаления" : null);

  return (
    <div className={`w-fit ${className}`}>
      <Tooltip text={reason}>
        <button
          type="button"
          onClick={onClick}
          disabled={disabled || !data || Boolean(reason)}
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-red-600 transition-colors hover:bg-red-50 disabled:pointer-events-none disabled:opacity-50"
        >
          <Trash2 className="h-4 w-4" /> {ACTION_LABELS.deleteCase}
        </button>
      </Tooltip>
    </div>
  );
}

export function CaseControlButton({ caseId }) {
  const client = useQueryClient();
  const control = useCaseControl();
  const change = useMutation({
    mutationFn: (enabled) => api.put(`/users/me/case-control/${caseId}`, { enabled }),
    onSuccess: () => refreshCaseControl(client),
  });
  const checked = change.isPending ? change.variables : Boolean(control.data?.includes(caseId));
  const error = control.isError ? "Не удалось загрузить отметку" : change.isError ? "Не удалось сохранить отметку" : null;

  return (
    <div>
      <button type="button" role="switch" aria-checked={checked}
        disabled={!control.data || change.isPending}
        onClick={() => change.mutate(!checked)}
        className={`inline-flex items-center gap-3 rounded-lg border px-3 py-2 text-sm font-medium transition-colors disabled:opacity-60 ${checked ? "border-blue-300 bg-blue-100 text-blue-800" : "border-slate-300 text-slate-700 hover:bg-gray-100"}`}
      >
        {CASE_NOTES_LABELS.takeControl}
        <span aria-hidden="true" className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? "bg-blue-600" : "bg-slate-300"}`}>
          <span className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white motion-safe:transition-transform ${checked ? "translate-x-4" : ""}`} />
        </span>
      </button>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

/** Общие действия создания, просмотра и редактирования случая */
export function CaseFormActions({
  caseId,
  creating,
  editing,
  saving,
  uploading = false,
  loading = false,
  canEdit,
  canEditNotes = false,
  onCancel,
  onSave,
  onEdit,
  onDelete,
}) {
  return (
    <div className="flex justify-end gap-3 border-t border-gray-200 bg-gray-50 px-6 py-4">
      {!creating && !editing && canEdit && onDelete && (
        <DeleteCaseButton caseId={caseId} onClick={onDelete} disabled={loading} className="mr-auto" />
      )}
      {!creating && canEditNotes && <CaseControlButton key={caseId} caseId={caseId} />}
      <button
        onClick={onCancel}
        disabled={saving || uploading}
        className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 disabled:opacity-50"
      >
        {creating || editing ? ACTION_LABELS.cancel : ACTION_LABELS.close}
      </button>
      {creating || editing ? (
        <button
          onClick={(event) => {
            shakeInvalidFields(event.currentTarget.closest("[data-case-window]"));
            onSave();
          }}
          disabled={saving || loading || uploading}
          className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white shadow-md transition-all ${saving || loading || uploading ? "cursor-not-allowed bg-slate-300 opacity-80 shadow-none" : "bg-green-600 hover:bg-green-700 active:scale-95"}`}
        >
          {uploading ? (
            <>
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
              {DOCUMENT_LABELS.uploading}
            </>
          ) : saving ? (
            creating ? (
              "Создание случая..."
            ) : (
              "Сохранение..."
            )
          ) : (
            <>
              <Save className="h-4 w-4" />
              {creating ? "Создать случай" : ACTION_LABELS.save}
            </>
          )}
        </button>
      ) : (
        (canEdit || canEditNotes) && (
          <button
            onClick={onEdit}
            disabled={loading}
            className="flex items-center gap-2 rounded-lg bg-[#245BC5] px-4 py-2 text-sm font-medium text-white shadow-md transition-all hover:bg-[#1D4CA8] active:scale-95 disabled:opacity-50"
          >
            <Edit className="h-4 w-4" />
            {ACTION_LABELS.edit}
          </button>
        )
      )}
    </div>
  );
}
