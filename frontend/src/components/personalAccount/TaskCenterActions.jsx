import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Ban, CheckCircle, ChevronDown, History, RotateCcw, Trash2 } from "lucide-react";
import { ACTION_LABELS, CASE_NOTES_LABELS } from "../../constants/labels";
import api from "../../api/api";
import { AnimatedCollapse } from "../common/AnimatedCollapse";
import { DeleteConfirmDialog } from "../common/DeleteConfirmDialog";
import { caseTaskPhotoUrl } from "../../hooks/api/useProfilePhoto";
import { AutoResizingTextarea } from "../Components";
import { useCaseNotesEdit } from "../../hooks/useCaseNotesEdit";
import { TaskHistoryTimeline } from "../RepairCase/TaskHistoryTimeline";
import { getTaskHistoryEvents } from "../RepairCase/taskHistory";
import { isClosedTaskStatus, useCaseTasks } from "../../hooks/api/useTasksApi";

const taskActionButton =
  "inline-flex h-8 items-center justify-center gap-2 rounded-md border px-3 text-sm font-medium disabled:opacity-50";
const primaryTaskAction =
  "border-transparent bg-[#245BC5] text-white enabled:hover:bg-[#1D4CA8]";
const outlineTaskAction =
  "border-slate-300 bg-white text-slate-700 enabled:hover:bg-slate-100";
const dangerTaskAction =
  "border-transparent bg-transparent text-red-700 enabled:hover:bg-red-50";

const taskActions = [
  {
    action: "submit",
    key: "completion_task_id",
    label: "Исполнить",
    Icon: CheckCircle,
    color: "border-transparent bg-green-600 text-white hover:bg-green-700",
  },
  {
    action: "accept",
    key: "review_task_id",
    label: "Принять",
    Icon: CheckCircle,
    color: primaryTaskAction,
  },
  {
    action: "return",
    key: "review_task_id",
    label: CASE_NOTES_LABELS.sendBack,
    Icon: RotateCcw,
    color: outlineTaskAction,
  },
  {
    action: "terminate",
    key: "terminate_task_id",
    label: "Прекратить задачу",
    Icon: Ban,
    color: dangerTaskAction,
  },
];

export function TaskCenterActions({
  row,
  userId,
  today,
  historyOpen,
  onToggleHistory,
}) {
  const historyQuery = useCaseTasks(userId, row.case_id);
  const historyEntry = historyQuery.data?.find(({ id }) => id === row.id);
  const events = getTaskHistoryEvents(historyEntry);
  const [error, setError] = useState("");
  const [claiming, setClaiming] = useState(false);
  const [confirmHide, setConfirmHide] = useState(false);
  const queryClient = useQueryClient();
  const hideMutation = useMutation({
    mutationFn: () => api.delete(`/users/me/task-center/${row.id}`),
    onSuccess: async () => {
      const queryKey = ["task-center", userId];
      await queryClient.cancelQueries({ queryKey, exact: true });
      queryClient.setQueryData(
        queryKey,
        (data) =>
          data && {
            ...data,
            items: data.items.filter(({ id }) => id !== row.id),
          },
      );
    },
  });
  const { fields, saveNotes, savingNotes } = useCaseNotesEdit(
    row.case_id,
    setError,
    { validateCachedActions: false },
  );
  const {
    claimTask,
    stageTaskCompletion,
    cancelTaskCompletion,
    completionDrafts,
  } = fields;
  const [draftKey, draft] = Object.entries(completionDrafts)[0] ?? [];
  const taskId = Number(draftKey);
  const draftLabel = taskActions.find(
    ({ action }) => action === draft?.action,
  )?.label;
  const closed = isClosedTaskStatus(row.status);
  const availableActions = closed
    ? []
    : taskActions.filter(({ key }) => row[key] != null);
  const busy = claiming || savingNotes;

  async function chooseAction({ action, key }) {
    const id = row[key];
    setError("");
    if (action !== "submit" || row.status === "rework") {
      stageTaskCompletion(id, "", action, row.revision);
      return;
    }
    setClaiming(true);
    try {
      await claimTask(id, row.revision);
    } catch (requestError) {
      const detail = requestError.response?.data?.detail;
      setError(
        typeof detail === "string"
          ? detail
          : "Не удалось взять задачу в работу",
      );
    } finally {
      setClaiming(false);
    }
  }

  return (
    <div className="space-y-2 bg-slate-50 py-3 pr-3 pl-[calc(var(--task-status-column-width,0px)+0.75rem)]">
      <div className="flex flex-wrap items-center gap-2">
        {events.length > 1 && (
          <button
            type="button"
            aria-expanded={historyOpen}
            onClick={onToggleHistory}
            className={`${taskActionButton} ${outlineTaskAction}`}
          >
            <History size={16} aria-hidden="true" />
            История исполнения ({events.length})
            <ChevronDown
              size={16}
              className={historyOpen ? "rotate-180" : ""}
              aria-hidden="true"
            />
          </button>
        )}
        {closed && row.can_hide && (
          <button
            type="button"
            className={`${taskActionButton} ${dangerTaskAction}`}
            onClick={() => {
              hideMutation.reset();
              setConfirmHide(true);
            }}
          >
            <Trash2 size={16} aria-hidden="true" />
            Удалить запись
          </button>
        )}
        {!draft &&
          availableActions.map(({ action, key, label, Icon, color }) => (
            <button
              key={action}
              type="button"
              disabled={busy}
              onClick={() => chooseAction({ action, key })}
              className={`${taskActionButton} ${color}`}
            >
              <Icon size={16} aria-hidden="true" />
              {label}
            </button>
          ))}
      </div>
      <DeleteConfirmDialog
        show={confirmHide}
        fileName={null}
        title="Удалить запись из Центра задач?"
        message="Запись исчезнет только из вашего списка в Центре задач. Сама задача, ответы и история останутся в карточке случая. Их можно будет посмотреть там."
        confirmLabel="Удалить запись"
        cancelLabel={ACTION_LABELS.cancel}
        isDeleting={hideMutation.isPending}
        onCancel={() => setConfirmHide(false)}
        onConfirm={() => hideMutation.mutate()}
        error={
          hideMutation.isError && (
            <p role="alert" className="mb-3 text-sm text-red-700">
              Не удалось удалить запись из списка. Попробуйте ещё раз.
            </p>
          )
        }
      />
      {historyQuery.isError && !historyEntry && (
        <p role="status" className="text-sm text-slate-600">
          Не удалось загрузить историю исполнения
        </p>
      )}
      {events.length > 1 && (
        <AnimatedCollapse open={historyOpen}>
          <div className="w-[calc(var(--task-description-column-width,100%)-0.25rem)] max-w-225 border-t border-slate-200 pt-2">
            <TaskHistoryTimeline
              entry={historyEntry}
              events={events}
              today={today}
              taskPhotoUrl={(id) => caseTaskPhotoUrl(row.case_id, id, userId)}
            />
          </div>
        </AnimatedCollapse>
      )}
      {!closed && draft && (
        <form
          className="w-[calc(var(--task-description-column-width,100%)-0.25rem)] max-w-225 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            setError("");
            void saveNotes();
          }}
        >
          <AutoResizingTextarea
            label={draftLabel}
            labelClassName="mb-1 block text-sm font-medium text-slate-700"
            ariaLabel={
              draft.action === "terminate"
                ? "Причина прекращения"
                : "Комментарий"
            }
            value={draft.message}
            maxLength={2000}
            isDisabled={busy}
            onChange={(message) =>
              stageTaskCompletion(taskId, message, draft.action)
            }
          />
          {draft.expired && (
            <p role="status" className="text-red-700">
              Действие больше недоступно. Проверьте состояние задачи.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              className={`${taskActionButton} ${outlineTaskAction}`}
              onClick={() => {
                setError("");
                void cancelTaskCompletion(taskId);
              }}
            >
              {ACTION_LABELS.cancel}
            </button>
            <button
              type="submit"
              disabled={busy || draft.expired || !draft.message.trim()}
              className={`${taskActionButton} ${primaryTaskAction}`}
            >
              Подтвердить
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
