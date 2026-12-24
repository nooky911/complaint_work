import { useCaseEvents } from "./useCaseEvents";
import { useAuth } from "../../context/AuthContext";
import { restrictedApi } from "../../api/restrictedView";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import api from "../../api/api";
import { buildFilterParams } from "../../utils/filterUtils";

// Хук для получения списка номеров случаев
export const useCaseDisplayNumbers = (search, enabled, direction = "loco") => {
  const { user } = useAuth();
  return useQuery({
    queryKey: [
      "cases",
      "display-numbers",
      direction,
      user?.id,
      !!user?.restricted_access,
      search,
    ],
    queryFn: async ({ signal }) => {
      if (user?.restricted_access) return restrictedApi.numbers(search, signal);
      const response = await api.get(
        direction === "train"
          ? "/train/case-numbers"
          : "/cases/display-numbers",
        {
          params: { search, limit: 50 },
          signal,
        },
      );
      return response.data;
    },
    enabled,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
};

// Хук для получения базовых опций фильтров
export const useFilterOptions = (enabled = true) => {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["filter-options", "static", user?.id, !!user?.restricted_access],
    queryFn: async ({ signal }) => {
      if (user?.restricted_access) return restrictedApi.filters(undefined, signal);
      const res = await api.get("/references/filter-options", {
        signal,
        params: { compact: true },
      });
      return res.data;
    },
    staleTime: 10 * 60 * 1000, // 10 минут
    enabled,
  });
};

// Хук для динамических опций фильтров
export const useDynamicFilterOptions = (filters, direction = "loco", enabled = true) => {
  const { user } = useAuth();
  const memoizedParams = useMemo(() => {
    const params = buildFilterParams(filters, 0, 50);
    params.delete("skip");
    params.delete("limit");
    return params.toString();
  }, [filters]);

  const active = enabled && user?.id != null && memoizedParams.length > 0;
  return useQuery({
    queryKey: [
      "dynamicFilterOptions",
      direction,
      user?.id,
      !!user?.restricted_access,
      // Отдельный неактивный ключ сразу снимает наблюдение с выполняемого запроса.
      active ? memoizedParams : null,
      active && direction === "loco" && (filters.my_team_only || filters.my_responsibility)
        ? user?.edit_team_id ?? null
        : null,
    ],
    queryFn: async ({ signal }) => {
      if (direction === "train")
        return (
          await api.get("/train/filter-options", {
            params: { filters: JSON.stringify(filters), compact: true },
            signal,
          })
        ).data;
      if (user?.restricted_access) return restrictedApi.filters(filters, signal);
      const res = await api.get(
        `/references/dynamic-filter-options?${memoizedParams}`,
        { signal, params: { compact: true } },
      );
      return res.data;
    },
    staleTime: 2 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
    enabled: active,
    refetchOnWindowFocus: false,
  });
};

// Хук для получения списка случаев
export const useCasesList = (
  filters,
  sortOrder,
  page = 1,
  limit = 25,
  direction = "loco",
  { enabled = true, subscribe = true } = {},
) => {
  const { user } = useAuth();
  useCaseEvents(direction, enabled && subscribe ? user?.id : null);
  return useQuery({
    queryKey: [
      direction === "train" ? "train-cases" : "cases",
      user?.id,
      !!user?.restricted_access,
      filters,
      sortOrder,
      page,
      limit,
      direction === "loco" && (filters.my_team_only || filters.my_responsibility)
        ? user?.edit_team_id ?? null
        : null,
    ],
    queryFn: async ({ signal }) => {
      if (direction === "train") {
        return (
          await api.get("/train/cases", {
            signal,
            params: {
              page,
              limit,
              search: filters.search || "",
              sort_order: sortOrder,
              filters: JSON.stringify(filters),
            },
          })
        ).data;
      }
      if (user?.restricted_access)
        return restrictedApi.list(filters, sortOrder, page, limit);
      const skip = (page - 1) * limit;
      const params = buildFilterParams(filters, skip, limit);
      params.append("sort_order", sortOrder);
      const res = await api.get(`/cases/?${params.toString()}`, { signal });
      return res.data;
    },
    staleTime: 2 * 60 * 1000,
    enabled,
    refetchOnWindowFocus: true,
  });
};

// Хук для получения деталей случая
export const useCaseDetail = (caseId) => {
  const { user } = useAuth();
  return useQuery({
    queryKey: user?.restricted_access
      ? ["restricted-case", user.id, caseId]
      : ["case", caseId],
    queryFn: async () => {
      if (!caseId) return null;
      if (user?.restricted_access) return restrictedApi.detail(caseId);
      const res = await api.get(`/cases/${caseId}`);
      return res.data;
    },
    enabled: !!caseId,
    staleTime: 5 * 60 * 1000, // 5 минут
  });
};

// Хук для обновления случая
export const useUpdateCase = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ caseId, data, headers }) => {
      const res = await api.patch(`/cases/${caseId}`, data, { headers });
      return res.data;
    },
    onMutate: async ({ caseId, data }) => {
      await queryClient.cancelQueries({ queryKey: ["case", caseId] });
      await queryClient.cancelQueries({ queryKey: ["cases"] });

      const previousCaseData = queryClient.getQueryData(["case", caseId]);

      const previousCasesQueries = queryClient.getQueriesData({
        queryKey: ["cases"],
      });

      const currentCase = queryClient.getQueryData(["case", caseId]);
      const updatedCase = { ...currentCase, ...data };
      queryClient.setQueryData(["case", caseId], updatedCase);

      queryClient.setQueriesData({ queryKey: ["cases"] }, (old) => {
        if (!old || !Array.isArray(old.items)) return old;
        return {
          ...old,
          items: old.items.map((c) => (c.id === caseId ? updatedCase : c)),
        };
      });

      return { previousCaseData, previousCasesQueries };
    },
    onError: (error, variables, context) => {
      // Rollback при ошибке
      if (context?.previousCaseData) {
        queryClient.setQueryData(
          ["case", variables.caseId],
          context.previousCaseData,
        );
      }
      if (context?.previousCasesQueries) {
        context.previousCasesQueries.forEach(([queryKey, queryData]) => {
          queryClient.setQueryData(queryKey, queryData);
        });
      }
      console.error("Ошибка обновления случая:", error);
    },
    onSuccess: (updatedCase) => {
      queryClient.setQueryData(["case", updatedCase.id], updatedCase);

      queryClient.setQueriesData({ queryKey: ["cases"] }, (old) => {
        if (!old || !Array.isArray(old.items)) return old;
        return {
          ...old,
          items: old.items.map((c) =>
            c.id === updatedCase.id ? updatedCase : c,
          ),
        };
      });
      queryClient.invalidateQueries({ queryKey: ["case", updatedCase.id] });
      queryClient.invalidateQueries({ queryKey: ["cases"] });
    },
  });
};

// Хук для удаления случая
export const useDeleteCase = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ caseId, revision }) => {
      await api.delete(`/cases/${caseId}`, {
        params: { expected_revision: revision },
      });
    },
    onSettled: (_data, _error, { caseId }) => {
      queryClient.invalidateQueries({ queryKey: ["cases"] });
      queryClient.invalidateQueries({ queryKey: ["case", caseId] });
    },
  });
};

// Хук для блокировки случая
export const useLockCase = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ caseId, headers }) => {
      const res = await api.post(`/cases/${caseId}/lock`, null, { headers });
      return res.data;
    },
    onSuccess: (updatedCase) => {
      queryClient.setQueryData(["case", updatedCase.id], updatedCase);
      queryClient.invalidateQueries({ queryKey: ["cases"] });
    },
  });
};

// Хук для снятия блокировки
export const useUnlockCase = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ caseId, headers }) => {
      await api.post(`/cases/${caseId}/unlock`, null, { headers });
      return caseId;
    },
    onSuccess: (caseId) => {
      queryClient.invalidateQueries({ queryKey: ["case", caseId] });
      queryClient.invalidateQueries({ queryKey: ["cases"] });
    },
  });
};
