import { useQuery } from "@tanstack/react-query";
import api from "../../api/api";
import { useAuth } from "../../context/AuthContext";

const endpoint = "/users/me/case-control";

export function canControlCase(user, direction) {
  return !!user && (
    user.role === "superadmin" ||
    [direction, "both"].includes(user.direction)
  ) && ["loco", "train"].includes(direction);
}

export function useCaseControl(direction) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["case-control", user?.id, direction],
    enabled: user?.id != null,
    queryFn: async ({ signal }) => (await api.get(endpoint, { signal, params: { direction } })).data,
    staleTime: 0,
  });
}

export function refreshCaseControl(queryClient) {
  return Promise.all(
    ["case-control", "cases", "train-cases", "dynamicFilterOptions"].map((key) =>
      queryClient.invalidateQueries({ queryKey: [key] }),
    ),
  );
}
