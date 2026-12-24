import { CASE_NOTES_LABELS } from "../../constants/labels";

export const taskHistoryLabels = {
  submit: CASE_NOTES_LABELS.completionResult,
  return: CASE_NOTES_LABELS.rework,
  accept: CASE_NOTES_LABELS.accept,
  reassign: "Переназначение",
  terminate: "Прекращено",
};

export function getTaskHistoryEvents(entry) {
  if (entry?.workflow_history?.length) return entry.workflow_history;
  if (!entry?.completion_message) return [];
  return [{
    action: "submit",
    name: entry.recipients?.find(({ completed }) => completed)?.name,
    message: entry.completion_message,
    at: entry.completed_at,
  }];
}
