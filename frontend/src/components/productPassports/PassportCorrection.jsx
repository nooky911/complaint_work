import { ACTION_LABELS, FEEDBACK_LABELS, PASSPORT_LABELS, REPAIR_FIELDS_LABELS, SHARED_LABELS } from "../../constants/labels";
import { useState } from "react";
import { PassportDialog } from "./PassportDialog";
import { PassportFiles } from "./PassportFiles";
import { Loader2 } from "lucide-react";
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useAuth } from "../../context/AuthContext";
import api from "../../api/api";
import { useProductPassport } from "../../hooks/api/index.jsx";
import { EditableField, SearchableSelect } from "../inputs/index.jsx";
import { canEditDirection } from "../../utils/userSections";
import { isValidManufactureDate } from "../../utils/validators";
import {
  formatDate,
  formatApiError,
  passportNodeSubtitle,
} from "../../utils/formatters";

/** Открывает форму исправления поверх карточки выбранного экземпляра */
export function PassportCorrectionButton({
  passportId,
  nodeId,
  direction,
  caseContext,
  onSaved,
}) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const passport = useProductPassport(open ? passportId : null, {
    refresh: true,
  });
  const removed = useQuery({
    queryKey: [
      "product-passports",
      passportId,
      nodeId,
      "removed-instance",
      caseContext?.case_id,
      caseContext?.expected_case_revision,
    ],
    queryFn: async ({ signal }) =>
      (
        await api.get(
          `/product-passports/${passportId}/nodes/${nodeId}/removed-instance`,
          {
            params: { case_id: caseContext.case_id },
            signal,
          },
        )
      ).data,
    enabled:
      open && !!caseContext?.case_id && canEditDirection(user, direction || "loco"),
    staleTime: 0,
    retry: false,
  });
  const saving =
    useIsMutating({
      mutationKey: ["passport-correction", passportId, nodeId],
    }) > 0;
  if (!canEditDirection(user, direction || "loco")) return null;
  const currentNode = passport.data?.nodes.find((item) => item.id === nodeId);
  const node =
    removed.data && currentNode
      ? {
          ...currentNode,
          ...removed.data,
          manufacture_date: removed.data.manufacture_date_text,
        }
      : currentNode;
  const title = removed.data
    ? "Исправить данные снятой детали"
    : PASSPORT_LABELS.edit;
  const loading =
    passport.isFetching ||
    (open &&
      !!caseContext?.case_id &&
      (removed.isPending || removed.isFetching));
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-50"
      >
        {PASSPORT_LABELS.edit}
      </button>
      {open && (
        <PassportDialog
          title={title}
          closeOnDismiss={!caseContext || !!caseContext.case_id}
          subtitle={
            loading || removed.isError ? null : passportNodeSubtitle(node)
          }
          onClose={() => {
            if (!saving) setOpen(false);
          }}
        >
          <div className="space-y-3 p-5">
            {loading ? (
              <p role="status" className="text-sm text-slate-600">
                Загрузка паспорта…
              </p>
            ) : node && !passport.isError && !removed.isError ? (
              <PassportCorrectionForm
                passportId={passportId}
                node={node}
                caseContext={caseContext}
                removedInstance={!!removed.data}
                onSaved={(result) => {
                  onSaved(result);
                  setOpen(false);
                }}
              />
            ) : (
              <p role="alert" className="text-sm text-red-700">
                Не удалось загрузить позицию паспорта
              </p>
            )}
          </div>
        </PassportDialog>
      )}
    </>
  );
}

/** Показывает одно и то же исправление в паспорте и в форме случая */
function formatManufactureDate(value = "") {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatDate(value) : value;
}

export function PassportCorrectionForm({
  passportId,
  node,
  caseContext,
  removedInstance = false,
  onSaved,
}) {
  const queryClient = useQueryClient();
  const [keepScans, setKeepScans] = useState(true);
  const [version] = useState(node.version);
  const [initial] = useState({
    equipment_id: node.equipment_id,
    serial_number: node.serial_number || "",
    manufacture_date_text: formatManufactureDate(node.manufacture_date || ""),
    reason: "",
  });
  const [form, setForm] = useState(initial);
  const types = useQuery({
    queryKey: [
      "product-passports",
      passportId,
      node.id,
      "types",
      caseContext,
      caseContext && version,
    ],
    queryFn: async () =>
      (
        await api.get(
          `/product-passports/${passportId}/nodes/${node.id}/types`,
          {
            params: caseContext && {
              ...caseContext,
              expected_version: version,
            },
          },
        )
      ).data,
    enabled: !removedInstance,
    ...(caseContext ? { staleTime: 0, retry: false } : {}),
  });
  const emptyValue = (value) =>
    ["", "б/н", "—", "-"].includes(
      String(value || "")
        .trim()
        .toLowerCase(),
    );
  const sameOrAdded = (before, after) =>
    emptyValue(before) || String(before).trim() === String(after || "").trim();
  const manufactureDate = formatManufactureDate(form.manufacture_date_text);
  const canKeepScans =
    sameOrAdded(node.serial_number, form.serial_number) &&
    sameOrAdded(initial.manufacture_date_text, manufactureDate);
  const currentFiles = useQuery({
    queryKey: ["passport-files", passportId, node.id, "current"],
    queryFn: async ({ signal }) =>
      (
        await api.get(
          `/product-passports/${passportId}/nodes/${node.id}/files`,
          { signal },
        )
      ).data,
    enabled: !removedInstance && (!caseContext || types.isSuccess),
    staleTime: 30000,
  });
  const save = useMutation({
    mutationKey: ["passport-correction", passportId, node.id],
    mutationFn: () => {
      const path = `/product-passports/${passportId}/nodes/${node.id}`;
      const instanceFields = {
        reason: form.reason,
        serial_number:
          form.serial_number === initial.serial_number
            ? undefined
            : form.serial_number,
        manufacture_date_text:
          manufactureDate === initial.manufacture_date_text
            ? undefined
            : manufactureDate,
      };
      if (removedInstance) {
        return api.patch(
          `${path}/removed-instance`,
          {
            ...instanceFields,
            expected_case_revision: caseContext.expected_case_revision,
          },
          { params: { case_id: caseContext.case_id } },
        );
      }
      return api.patch(path, {
        ...instanceFields,
        equipment_id: form.equipment_id,
        ...caseContext,
        preserve_existing_files: canKeepScans ? keepScans : undefined,
        expected_version: version,
      });
    },
    onSuccess: async ({ data }) => {
      onSaved(data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["product-passports"] }),
        queryClient.invalidateQueries({
          queryKey: ["passport-files", passportId, node.id],
        }),
        ...(node.direction === "train"
          ? [
              queryClient.invalidateQueries({ queryKey: ["train-cases"] }),
              queryClient.invalidateQueries({
                queryKey: ["train-filter-options"],
              }),
              queryClient.invalidateQueries({
                queryKey: ["dynamicFilterOptions", "train"],
              }),
              queryClient.invalidateQueries({ queryKey: ["train-passport"] }),
              queryClient.invalidateQueries({
                queryKey: ["train-replacement-preview"],
              }),
            ]
          : [
              queryClient.invalidateQueries({ queryKey: ["case"] }),
              queryClient.invalidateQueries({ queryKey: ["cases"] }),
            ]),
      ]);
    },
  });
  return (
    <>
      {!removedInstance &&
        caseContext &&
        types.isSuccess &&
        !types.isFetching && (
          <PassportFiles
            passportId={passportId}
            nodeId={node.id}
            expectedVersion={version}
          />
        )}
      <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-200/60 p-3 shadow-sm">
        {!removedInstance && types.isError && (
          <p role="alert" className="text-xs text-red-700">
            {formatApiError(
              types.error,
              "Не удалось проверить позицию паспорта",
            )}{" "}
            <button
              type="button"
              onClick={() => types.refetch()}
              className="underline"
            >
              {ACTION_LABELS.retry}
            </button>
          </p>
        )}
        {!removedInstance && !!types.data?.length && (
          <SearchableSelect
            label={SHARED_LABELS.equipment_type}
            value={form.equipment_id}
            options={types.data}
            onChange={(equipment_id) => setForm({ ...form, equipment_id })}
          />
        )}
        <EditableField
          label={SHARED_LABELS.factory_number}
          maxLength={255}
          value={form.serial_number}
          isEditing
          onChange={(serial_number) => setForm({ ...form, serial_number })}
        />
        <EditableField
          label={REPAIR_FIELDS_LABELS.manufacture_date}
          maxLength={100}
          value={form.manufacture_date_text}
          isEditing
          onChange={(manufacture_date_text) => {
            if (isValidManufactureDate(manufacture_date_text))
              setForm({ ...form, manufacture_date_text });
          }}
        />
        <EditableField
          label={
            <>
              Причина исправления{" "}
              <span className="font-normal tracking-normal normal-case">
                *обязательно для заполнения
              </span>
            </>
          }
          maxLength={2000}
          type="textarea"
          value={form.reason}
          isEditing
          onChange={(reason) => setForm({ ...form, reason })}
        />
        {canKeepScans &&
          !!currentFiles.data?.files?.length &&
          form.equipment_id !== node.equipment_id && (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={keepScans}
                onChange={(event) => setKeepScans(event.target.checked)}
              />
              Сохранить привязанные сканы паспорта
            </label>
          )}
        {save.isError && (
          <p role="alert" className="text-xs text-red-700">
            {formatApiError(save.error, "Не удалось сохранить исправление")}
          </p>
        )}
        <button
          type="button"
          disabled={
            !form.reason.trim() ||
            save.isPending ||
            (!removedInstance && (types.isPending || types.isError))
          }
          onClick={() => save.mutate()}
          className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition-colors enabled:bg-indigo-600 enabled:text-white enabled:hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-600 ${save.isPending ? "cursor-wait" : "disabled:cursor-not-allowed"}`}
        >
          {save.isPending && (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          )}
          {save.isPending ? FEEDBACK_LABELS.saving : "Сохранить исправление"}
        </button>
      </div>
    </>
  );
}
