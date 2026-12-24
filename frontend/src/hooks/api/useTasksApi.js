import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import api from "../../api/api";

export const caseTasksKey = (userId, caseId) => ["case-tasks", userId, caseId];

export const TASK_STATUS_PRIORITY = {
  overdue: 0,
  review: 1,
  active: 2,
  rework: 2,
  completed: 3,
  terminated: 3,
};

export function isClosedTaskStatus(status) {
  return status === "completed" || status === "terminated";
}

export function hasCaseTaskAction(tasks, taskId, { action, expected_revision }) {
  const field = action === "submit" ? "completion_task_id" : action === "terminate" ? "terminate_task_id" : "review_task_id";
  return tasks.some((task) => task[field] === taskId && task.revision === expected_revision);
}

export function getCaseTaskType(entry, userId, kind = entry.kind) {
  if (kind === "reminder") return "reminder";
  if (userId != null && (entry.author_photo_user_id ?? entry.pendingDraft?.author_id) === userId) return "authored";
  if (userId != null && entry.observers?.some(({ id }) => id === userId)) return "copy";
  return "assigned";
}

export function useCaseTasks(userId, caseId, active = true, { staleTime = 0 } = {}) {
  return useQuery({
    queryKey: caseTasksKey(userId, caseId),
    enabled: active && caseId != null && userId != null,
    queryFn: async ({ signal }) =>
      (await api.get(`/users/me/case-notes/${caseId}/tasks`, { signal })).data,
    staleTime,
    refetchInterval: active ? 5_000 : false,
  });
}

export function useTaskRecipients(userId, caseId, enabled) {
  const query = useQuery({
    queryKey: ["task-recipients", userId, caseId, "with-editing-group"],
    enabled: caseId != null && userId != null && enabled,
    staleTime: 0,
    queryFn: async ({ signal }) =>
      (await api.get("/users/me/task-recipients", {
        signal, params: { case_id: caseId, include_editing_group: true },
      })).data,
  });
  return {
    ...query,
    data: query.data?.recipients,
    observerOptions: query.data?.observers ?? [],
    editingGroup: query.data?.editing_group,
  };
}

export function useTaskFilterRecipients(userId, direction, enabled) {
  return useQuery({
    queryKey: ["task-filter-recipients", userId, direction],
    enabled: userId != null && enabled,
    queryFn: async ({ signal }) =>
      (await api.get("/users/me/task-filter-recipients", { signal, params: { direction } })).data,
  });
}

export const taskNotificationsKey = (userId) => ["notifications", userId, "pages"];

export function useTaskNotifications(userId) {
  return useInfiniteQuery({
    queryKey: taskNotificationsKey(userId),
    enabled: userId != null,
    initialPageParam: null,
    queryFn: async ({ signal, pageParam }) =>
      (await api.get("/users/me/notifications", { signal, params: pageParam ?? undefined })).data,
    getNextPageParam: (lastPage) => lastPage.next_cursor,
    staleTime: 30_000,
    refetchInterval: 15_000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: "always",
  });
}

export function saveCaseNotes(caseId, payload) {
  return api.put(`/users/me/case-notes/${caseId}`, payload);
}

export function refreshTaskQueries(queryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["task-center"] }),
    queryClient.invalidateQueries({ queryKey: ["due-reminder"] }),
    queryClient.invalidateQueries({
      predicate: ({ queryKey: [key, variant] }) =>
        key === "train-cases" || (key === "cases" && variant !== "display-numbers"),
    }),
    queryClient.invalidateQueries({ queryKey: ["notifications"] }),
    queryClient.invalidateQueries({ queryKey: ["case-tasks"] }),
    queryClient.invalidateQueries({ queryKey: ["task-filter-recipients"] }),
  ]);
}
