import DialogHeader from "../common/DialogHeader";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Bell, Building2, CalendarDays, Check, Link2, Package, Train } from "lucide-react";
import electricTrainIcon from "../../assets/icons/electric-train.png";
import { CASE_NOTES_LABELS } from "../../constants/labels";
import { formatDate } from "../../utils/formatters";
import api from "../../api/api";
import { refreshTaskQueries } from "../../hooks/api/useTasksApi";

function acknowledge({ id, revision }, read) {
  return api.post("/users/me/reminders/acknowledge", null, {
    params: { reminder_id: id, revision, read },
  });
}

function DueReminder({ reminder, onRead, busy, error }) {
  const dialog = useRef(null);
  const { id, revision } = reminder;

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    void acknowledge({ id, revision }, false).catch(() => {});
  }, [id, revision]);

  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby="due-reminder-title"
      onCancel={(event) => event.preventDefault()}
      className="fixed inset-0 m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-3xl overflow-auto rounded-2xl bg-white text-slate-900 shadow-2xl backdrop:bg-slate-900/60 backdrop:backdrop-blur-sm"
    >
      <DialogHeader>
        <Bell size={22} className="text-slate-600" aria-hidden="true" />
        <h2 id="due-reminder-title" className="text-lg font-bold">
          {CASE_NOTES_LABELS.reminder}
        </h2>
      </DialogHeader>
      <div className="space-y-5 px-5 py-5 sm:px-7">
        <p className="text-xl font-bold whitespace-pre-wrap wrap-anywhere">{reminder.message}</p>
        <div className="flex items-center gap-4 overflow-x-auto rounded-lg bg-slate-100 px-3 py-2.5 text-sm whitespace-nowrap text-black">
          <button type="button" disabled={busy} onClick={() => onRead(true)}
            className="inline-flex shrink-0 items-center gap-2 font-semibold text-blue-700 underline underline-offset-3 disabled:opacity-50">
            <Link2 size={19} className="shrink-0 text-slate-500" aria-hidden="true" />
            Случай №{reminder.number}
          </button>
          {reminder.vehicle && (
            <span className="inline-flex shrink-0 items-center gap-2 border-l border-slate-200 pl-4">
              {reminder.direction === "train" ? (
                <img src={electricTrainIcon} alt="" className="size-5 shrink-0 object-contain" />
              ) : (
                <Train size={19} className="shrink-0 text-slate-500" aria-hidden="true" />
              )}
              <span className="wrap-anywhere">{reminder.vehicle}</span>
            </span>
          )}
          {reminder.equipment && (
            <span className="inline-flex min-w-0 items-center gap-2 border-l border-slate-200 pl-4">
              <Package size={19} className="shrink-0 text-slate-500" aria-hidden="true" />
              <span className="truncate" title={reminder.equipment}>{reminder.equipment}</span>
            </span>
          )}
          {reminder.supplier && (
            <span className="inline-flex shrink-0 items-center gap-2 border-l border-slate-200 pl-4">
              <Building2 size={19} className="shrink-0 text-slate-500" aria-hidden="true" />
              {reminder.supplier}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
          <div className="flex items-center gap-3">
            <CalendarDays size={23} className="text-slate-500" aria-hidden="true" />
            <div>
              <p className="text-sm text-slate-600">{CASE_NOTES_LABELS.reminderDate}</p>
              <p className="font-bold">{formatDate(reminder.reminder_date)}</p>
            </div>
          </div>
          <button type="button" autoFocus disabled={busy} onClick={() => onRead(false)}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800 disabled:opacity-50">
            <Check size={18} aria-hidden="true" /> Прочитано
          </button>
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      </div>
    </dialog>,
    document.body,
  );
}

export default function ReminderDialog({ userId }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const key = ["due-reminder", userId];
  const query = useQuery({
    queryKey: key,
    enabled: userId != null,
    queryFn: async ({ signal }) =>
      (await api.get("/users/me/reminders/next", { signal })).data,
    refetchOnMount: "always",
    refetchInterval: 30_000,
  });
  const read = useMutation({
    mutationFn: ({ reminder }) => acknowledge(reminder, true),
    onSuccess: async (_, { reminder, openCase }) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, (current) => current?.id === reminder.id ? null : current);
      if (openCase) {
        navigate(reminder.direction === "train" ? "/train" : "/dashboard", {
          state: { taskTarget: { id: reminder.id, caseId: reminder.case_id, number: reminder.number } },
        });
      }
      await refreshTaskQueries(client);
    },
    onError: (error) => {
      if (error.response?.status === 409) void query.refetch();
    },
  });
  const reminder = query.data;
  if (!reminder) return null;
  const error = read.variables?.reminder?.id === reminder.id && read.isError
    ? read.error?.response?.data?.detail || "Не удалось отметить напоминание прочитанным."
    : null;
  return (
    <DueReminder key={reminder.id} reminder={reminder}
      busy={read.isPending} error={error}
      onRead={(openCase) => read.mutate({ reminder, openCase })} />
  );
}
