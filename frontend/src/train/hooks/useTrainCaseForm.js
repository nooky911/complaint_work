import { withDefaultManualFaultyItems } from "../../utils/formatters";
import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { canAssignCaseOwner } from "../../utils/userSections";
import api from "../../api/api";
import { useAuth } from "../../context/AuthContext";
import { useCaseLease } from "../../hooks/useCaseLease";
import { usePendingCaseFiles } from "../../hooks/usePendingCaseFiles";
import { blank, message, trainCasePayload } from "../utils/caseFormData";

/** Управляет поездной записью, сохранением, отменой и блокировкой */
export function useTrainCaseForm({ initial, onClose, onSaved }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [data, setData] = useState(() =>
    initial.id
      ? structuredClone(initial)
      : {
          ...blank(),
          user_id: canAssignCaseOwner(user, "train") ? user.id : null,
        },
  );
  const [editing, setEditing] = useState(!initial.id),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const { pendingFiles, addPendingFiles, addPendingLink, removePendingFile, uploadPending } = usePendingCaseFiles();
  const [baseline, setBaseline] = useState(initial);
  const usersQuery = useQuery({
    queryKey: ["users"],
    queryFn: async () => (await api.get("/users/")).data,
    enabled: user.role === "superadmin",
  });
  const id = data.id;
  const caseDetailKey = ["train-case-detail", user.id, id];
  const { data: viewedCase } = useQuery({
    queryKey: caseDetailKey,
    queryFn: async ({ signal }) => (await api.get(`/train/cases/${id}`, { signal })).data,
    enabled: id != null && !editing && !busy,
  });
  const lease = useCaseLease({
    caseId: id,
    editing,
    saving: busy,
    lockPath: `/train/cases/${id}/lock`,
    heartbeatPath: `/train/cases/${id}/heartbeat`,
    unlockPath: `/train/cases/${id}/unlock`,
    onError: (e) => setError(message(e)),
  });
  const update = useCallback(
    (key, value) =>
      setData((d) => {
        const next = value === "" ? null : (value ?? null);
        return d[key] === next
          ? d
          : {
              ...d,
              [key]: next,
            };
      }),
    [],
  );
  const startEdit = async () => {
    setBusy(true);
    setError("");
    try {
      const fresh = await lease.acquire();
      if (!fresh) return;
      setData(fresh);
      setBaseline(fresh);
      setEditing(true);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const unlock = () => {
    const headers = lease.finish();
    if (headers) api.post(`/train/cases/${id}/unlock`, null, { headers }).catch(() => {});
  };
  const close = () => {
    if (busy) return;
    if (id && editing) unlock();
    onClose();
  };
  const saveFiles = async (caseId) => {
    try {
      await uploadPending(caseId);
      return true;
    } catch {
      setError("Случай сохранён. Повторите загрузку оставшихся вложений.");
      return false;
    }
  };
  const retryFiles = async () => {
    if (!id || busy) return;
    setBusy(true);
    setError("");
    try {
      await saveFiles(id);
    } finally {
      setBusy(false);
    }
  };
  const save = async ({ replacementLinks, levels, managedRoles, usesPassportReplacement }, notesPayload) => {
    setError("");
    setBusy(true);
    try {
      const payload = { ...trainCasePayload(data), ...notesPayload };
      if (replacementLinks) payload.passport_links = replacementLinks;
      if (!usesPassportReplacement) payload.replacement_items = [];
      if (!id) {
        payload.manual_faulty_items = withDefaultManualFaultyItems(
          payload.manual_faulty_items, payload.train.wagon_node_ids, levels, managedRoles,
        );
      }
      const saved = (
        await (id
          ? api.put(`/train/cases/${id}`, payload, { headers: await lease.forSave() })
          : api.post("/train/cases", payload))
      ).data;
      lease.finish();
      queryClient.setQueryData(["train-case-detail", user.id, saved.id], saved);
      setData(saved);
      setBaseline(saved);
      setEditing(false);
      const filesSaved = await saveFiles(saved.id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["train-filter-options"] }),
        queryClient.invalidateQueries({ queryKey: ["dynamicFilterOptions", "train"] }),
      ]);
      await onSaved(saved);
      if (!id && filesSaved) onClose();
      return true;
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!id || busy) return false;
    setBusy(true);
    setError("");
    try {
      await api.delete(`/train/cases/${id}`, {
        params: { expected_revision: (viewedCase || data).revision },
      });
      await queryClient.invalidateQueries({ queryKey: ["train-cases"] });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["train-filter-options"] }),
        queryClient.invalidateQueries({ queryKey: ["dynamicFilterOptions", "train"] }),
      ]);

      onClose();
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const cancel = () => {
    if (!id || !editing) {
      close();
      return;
    }
    unlock();
    setData(structuredClone(baseline));
    setEditing(false);
    setError("");
  };

  const updateDocument = (document, key, value) =>
    setData((d) => ({ ...d, [document]: { ...d[document], [key]: value } }));
  return {
    data: editing ? data : (viewedCase || data),
    setData,
    editing,
    busy,
    error,
    setError,
    pendingFiles,
    retryFiles,
    addPendingFiles,
    addPendingLink,
    removePendingFile,
    updateWarrantyField: (key, value) =>
      updateDocument("warranty_work", key, value),
    updateWaybillField: (key, value) =>
      updateDocument("waybill_doc", key, value),
    user,
    users: usersQuery.data || [user],
    id,
    update,
    startEdit,
    close,
    save,
    remove,
    cancel,
  };
}
