import { getBusinessDate } from "../utils/businessDate";
import { CASE_NOTES_LABELS, CASE_VIEW_LABELS } from "../constants/labels";
import { caseTasksKey, hasCaseTaskAction, refreshTaskQueries, saveCaseNotes } from "./api/useTasksApi";
import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { formatToDB } from "../utils/formatters";
import { isValidDate } from "../utils/validators";
import { useAuth } from "../context/AuthContext";
import { newRequestId } from "../api/api";

// Не отправляем непроверенный результат после простоя вкладки между опросами.
const CLAIM_TTL_MS = 5 * 60_000;

function sendClaim(caseId, { task_id, expected_revision, claim_token }, action) {
  return saveCaseNotes(caseId, {
    task_claim: { task_id, expected_revision, claim_token, action },
  });
}

function releaseClaims(caseId, claims) {
  for (const claim of claims.values()) {
    // При закрытии карточки сеть может быть уже недоступна: есть серверный TTL.
    sendClaim(caseId, claim, "release").catch(() => {});
  }
  claims.clear();
}

export function taskEditKey(authorId, requestId) {
  return `${authorId}:${requestId}`;
}

export function useCaseNotesEdit(caseId, onError, { validateCachedActions = true, initialRecipients } = {}) {
  const client = useQueryClient();
  const { user } = useAuth();
  const [taskDraft, updateTaskDraft] = useState(() => initialRecipients
    ? { task: { kind: "task", recipient_ids: initialRecipients, request_id: newRequestId() } }
    : {});
  const [newTasks, setNewTasks] = useState([]);
  const [taskEdits, setTaskEdits] = useState({});
  const [taskDeletions, setTaskDeletions] = useState([]);

  const [completionDrafts, setCompletionDrafts] = useState({});
  const claims = useRef(new Map());

  const expireTaskCompletion = useCallback((taskId) => {
    const claim = claims.current.get(taskId);
    claims.current.delete(taskId);
    setCompletionDrafts((drafts) => {
      const current = drafts[taskId];
      return !current || current.expired
        ? drafts
        : { ...drafts, [taskId]: { ...current, expired: true } };
    });
    if (claim) void sendClaim(caseId, claim, "release").catch(() => {});
  }, [caseId]);

  useEffect(() => {
    const active = claims.current;
    const renew = async () => {
      if (document.hidden) return;
      for (const [taskId, claim] of active) {
        if (!claim.validUntil) continue;
        const validUntil = Date.now() + CLAIM_TTL_MS;
        try {
          await sendClaim(caseId, claim, "renew");
          claim.validUntil = Math.max(claim.validUntil, validUntil);
        } catch (error) {
          if (active.get(taskId) !== claim || ![403, 404, 409].includes(error.response?.status)) continue;
          expireTaskCompletion(taskId);
          void refreshTaskQueries(client);
        }
      }
    };
    const timer = window.setInterval(renew, 60_000);
    document.addEventListener("visibilitychange", renew);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", renew);
      releaseClaims(caseId, active);
    };
  }, [caseId, client, expireTaskCompletion]);

  const [fieldError, setFieldError] = useState(null);

  function failField(scope, field, message) {
    setFieldError({ scope, field });
    onError(message);
  }

  function clearFieldError(scope, fields) {
    setFieldError((error) =>
      error?.scope === scope && fields.includes(error.field) ? null : error,
    );
  }

  function clearChangedFields(scope, previous, next) {
    clearFieldError(scope, ["recipient_ids", "message", "reminder_date"]
      .filter((name) => previous?.[name] !== next[name]));
  }

  function stageTaskCompletion(taskId, message, action = "submit", revision) {
    clearFieldError(taskId, ["message"]);
    setCompletionDrafts((current) => ({
      ...current,
      [taskId]: {
        ...current[taskId], action, message,
        expected_revision: revision ?? current[taskId]?.expected_revision,
        expired: revision == null && current[taskId]?.expired,
      },
    }));
  }

  async function claimTask(taskId, revision) {
    const active = claims.current;
    if (active.has(taskId)) return;
    const claim = {
      task_id: taskId, expected_revision: revision, claim_token: newRequestId(),
    };
    active.set(taskId, claim);
    const validUntil = Date.now() + CLAIM_TTL_MS;
    try {
      await sendClaim(caseId, claim, "acquire");
    } catch (error) {
      if (active.get(taskId) === claim) active.delete(taskId);
      throw error;
    }
    // Отмена или закрытие могли произойти ещё до ответа на запрос.
    if (active.get(taskId) !== claim) {
      await sendClaim(caseId, claim, "release");
      return;
    }
    claim.validUntil = validUntil;
    setCompletionDrafts((current) => ({
      ...current,
      [taskId]: {
        action: "submit", message: current[taskId]?.message ?? "",
        expected_revision: revision, claim_token: claim.claim_token,
      },
    }));
  }

  function cancelTaskCompletion(taskId) {
    const claim = claims.current.get(taskId);
    claims.current.delete(taskId);
    clearFieldError(taskId, ["message"]);
    setCompletionDrafts((current) => {
      const next = { ...current };
      delete next[taskId];
      return next;
    });
    if (claim) {
      return sendClaim(caseId, claim, "release").catch(() => {
        onError("Не удалось снять бронь. Без продления она истечёт через 5 минут");
      });
    }
  }

  function prepareTaskCompletions() {
    if ([...claims.current].some(([id, claim]) => !claim.validUntil || !completionDrafts[id])) {
      onError("Дождитесь подтверждения исполнителя");
      return undefined;
    }
    const listedTasks = client.getQueryData(caseTasksKey(user?.id, caseId));
    const completions = [];
    for (const [id, draft] of Object.entries(completionDrafts)) {
      if (draft.expired) continue;
      const taskId = Number(id);
      const { action, message, expected_revision, claim_token } = draft;
      if (
        (claim_token && !(claims.current.get(taskId)?.validUntil > Date.now())) ||
        (validateCachedActions && listedTasks && !hasCaseTaskAction(listedTasks, taskId, draft))
      ) {
        expireTaskCompletion(taskId);
        continue;
      }
      completions.push({ task_id: taskId, expected_revision, claim_token, action, message: message.trim() });
    }
    const missing = completions.find(({ message }) => !message);
    if (missing) {
      failField(missing.task_id, "message", "Заполните комментарий к действию с задачей");
      return undefined;
    }
    return completions;
  }

  function stageTaskDeletion(target) {
    if (
      newTasks.some(
        (task) =>
          task.request_id === target.request_id &&
          task.author_id === target.author_id,
      )
    ) {
      setNewTasks((current) =>
        current.filter((task) => task.request_id !== target.request_id),
      );
      return;
    }
    setTaskDeletions((current) => [...current, target]);
  }
  function stageTaskEdit(payload, changedFields = []) {
    const key = taskEditKey(payload.author_id, payload.request_id);
    clearFieldError(key, changedFields);
    if (
      newTasks.some(
        (task) =>
          task.request_id === payload.request_id &&
          task.author_id === payload.author_id,
      )
    ) {
      setNewTasks((current) =>
        current.map((task) =>
          task.request_id === payload.request_id ? payload : task,
        ),
      );
      return;
    }
    setTaskEdits((current) => ({
      ...current,
      [taskEditKey(payload.author_id, payload.request_id)]: payload,
    }));
  }

  function clearTaskEdit(authorId, requestId) {
    const key = taskEditKey(authorId, requestId);
    clearFieldError(key, ["message", "reminder_date", "recipient_ids"]);
    setTaskEdits((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function resetTask(keepExpired = false) {
    claims.current.clear();
    setFieldError(null);
    updateTaskDraft({});
    setNewTasks([]);
    setTaskEdits({});
    setTaskDeletions([]);
    setCompletionDrafts((current) => keepExpired
      ? Object.fromEntries(Object.entries(current).filter(([, entry]) => entry.expired))
      : {});
  }

  function setTaskDraft(kind, next) {
    clearChangedFields(kind, taskDraft[kind], next);
    updateTaskDraft((current) => ({
      ...current,
      [kind]: { ...next, kind, request_id: newRequestId() },
    }));
  }

  function validateTask({
    kind,
    recipient_ids,
    observer_ids = [],
    message,
    reminder_date,
    request_id,
    original_reminder_date,
  }, scope = kind) {
    if (kind !== "reminder" && !recipient_ids.length) {
      if (scope !== null) failField(scope, "recipient_ids", "Выберите получателей задачи");
      return undefined;
    }
    if (!message.trim()) {
      if (scope !== null) failField(scope, "message",
        kind === "reminder"
          ? "Введите текст напоминания"
          : "Напишите, что нужно сделать",
      );
      return undefined;
    }
    const date = formatToDB(reminder_date);
    if (!date || !isValidDate(reminder_date, false)) {
      if (scope !== null) failField(scope, "reminder_date",
        kind === "reminder"
          ? "Укажите корректную дату напоминания"
          : "Укажите корректный срок исполнения",
      );
      return undefined;
    }
    const today = getBusinessDate();
    if (kind === "reminder" && date !== original_reminder_date && date <= today) {
      if (scope !== null) failField(scope, "reminder_date", "Выберите будущую дату напоминания");
      return undefined;
    }
    if (date !== original_reminder_date && date < today) {
      const label = kind === "reminder" ? CASE_NOTES_LABELS.reminderDate : CASE_NOTES_LABELS.deadline;
      if (scope !== null) failField(scope, "reminder_date", `${label} не может быть в прошлом`);
      return undefined;
    }
    return {
      request_id,
      kind,
      message: message.trim(),
      reminder_date: date,
        recipient_ids,
      observer_ids,
    };
  }

  function prepareTask(kind, scope = kind) {
    const entry = taskDraft[kind];
    if (!entry) return null;
    return validateTask({
      ...entry,
        message: entry.message ?? "",
      recipient_ids: kind === "reminder" ? [] : (entry.recipient_ids ?? []),
    }, scope);
  }

  function clearNewTaskDraft(kind) {
    clearFieldError(kind, ["recipient_ids", "message", "reminder_date"]);
    updateTaskDraft((current) => ({ ...current, [kind]: undefined }));
  }

  function stageNewTask(kind, authorId) {
    const task = prepareTask(kind);
    if (!task) {
      if (task === null)
        onError(
          kind === "reminder"
            ? "Заполните дату и текст напоминания"
            : "Выберите получателя задачи",
        );
      return false;
    }
    setNewTasks((current) => [...current, { ...task, author_id: authorId }]);
    clearNewTaskDraft(kind);
    return task.request_id;
  }

  function prepareNewTasks() {
    const prepared = [];
    for (const draft of newTasks) {
      const task = validateTask({ ...draft, original_reminder_date: undefined }, taskEditKey(draft.author_id, draft.request_id));
      if (!task) return undefined;
      prepared.push(task);
    }
    return prepared;
  }

  function prepareTaskUpdates() {
    const updates = [];
    for (const draft of Object.values(taskEdits)) {
      if (
        taskDeletions.some(
          (task) =>
            task.author_id === draft.author_id &&
            task.request_id === draft.request_id,
        )
      )
        continue;
      const task = validateTask(draft, taskEditKey(draft.author_id, draft.request_id));
      if (!task) return undefined;
      updates.push({ ...task, author_id: draft.author_id, expected_revision: draft.expected_revision });
    }
    return updates;
  }

  const [notesOnly, setNotesOnly] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);

  function closeNotes(keepExpired = false) {
    resetTask(keepExpired);
    setNotesOnly(false);
  }

  function cancelNotes() {
    releaseClaims(caseId, claims.current);
    closeNotes();
  }

  // undefined — ошибка проверки, пустой объект — заметки не менялись.
  function preparePayload() {
    const task = prepareTask("task");
    if (task === undefined) return;
    const reminder = prepareTask("reminder");
    if (reminder === undefined) return;
    const updates = prepareTaskUpdates();
    if (!updates) return;
    const created = prepareNewTasks();
    if (!created) return;
    const completions = prepareTaskCompletions();
    if (!completions) return;

    const payload = {};
    if (task) payload.task = task;
    if (reminder) payload.reminder = reminder;
    if (created.length) payload.new_tasks = created;
    if (updates.length) payload.task_updates = updates;
    if (taskDeletions.length) payload.task_deletions = taskDeletions;
    if (completions.length) payload.task_completions = completions;
    return payload;
  }

  async function afterSave(payload) {
    const submitted = new Set(payload.task_completions?.map(({ task_id }) => task_id));
    const unsent = Object.keys(completionDrafts).map(Number).filter((id) => !submitted.has(id));
    for (const id of unsent) expireTaskCompletion(id);
    closeNotes(true);
    if (unsent.length) {
      onError(`Комментарий к задаче не отправлен. Текст сохранён на вкладке «${CASE_VIEW_LABELS.notes}»`);
    }
    if (Object.keys(payload).length) await refreshTaskQueries(client);
  }

  async function saveNotes() {
    const payload = preparePayload();
    if (!payload) return;
    if (!Object.keys(payload).length) {
      await afterSave(payload);
      return;
    }
    setSavingNotes(true);
    try {
      await saveCaseNotes(caseId, payload);
      await afterSave(payload);
    } catch (error) {
      const detail = error.response?.data?.detail;
      onError(
        typeof detail === "string" ? detail : `Не удалось сохранить изменения на вкладке «${CASE_VIEW_LABELS.notes}»`,
      );
    } finally {
      setSavingNotes(false);
    }
  }

  return {
    fields: {
      hasFieldError: (scope, field) =>
        fieldError?.scope === scope && fieldError.field === field,
      taskDraft,
      setTaskDraft,
      newTasks,
      stageNewTask,
      prepareTask,
      canStageNewTask: (kind) => Boolean(prepareTask(kind, null)),
      clearNewTaskDraft,
      taskEdits,
      stageTaskEdit,
      clearTaskEdit,
      taskDeletions,
      stageTaskDeletion,
      completionDrafts,
      expireTaskCompletion,
      claimTask,
      stageTaskCompletion,
      cancelTaskCompletion,
    },
    preparePayload,
    afterSave,
    notesOnly,
    setNotesOnly,
    savingNotes,
    cancelNotes,
    saveNotes,
  };
}
