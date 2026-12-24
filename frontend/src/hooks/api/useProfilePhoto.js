import { useQuery } from "@tanstack/react-query";
import api from "../../api/api";

export const profilePhotoEndpoint = "/users/me/photo";
export const profilePhotoKey = (userId) => ["profile-photo", userId];

export function caseOwnerPhotoUrl(caseId, ownerId, grant) {
  if (caseId == null || ownerId == null) return undefined;
  return api.getUri({
    url: `/users/me/case-owner-photos/${caseId}/${ownerId}`,
    params: grant ? { grant } : undefined,
  });
}

export function caseTaskPhotoUrl(caseId, personId, viewerId) {
  if (caseId == null || personId == null || personId === viewerId) return undefined;
  return api.getUri({ url: `/users/me/case-notes/${caseId}/task-photos/${personId}` });
}

export function sharedEditorPhotoUrl(personId) {
  if (personId == null) return undefined;
  return api.getUri({ url: `/users/me/shared-editor-photos/${personId}` });
}

export function useProfilePhoto(userId) {
  return useQuery({
    queryKey: profilePhotoKey(userId),
    enabled: userId != null,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const { data, status } = await api.get(profilePhotoEndpoint, {
        responseType: "blob",
        signal,
      });
      return status === 204 ? null : data;
    },
  });
}

/** Загружает миниатюру через HTTP-кэш с проверкой доступа при обновлении */
export function useProfileThumbnail(viewerId, personId, scopeUrl) {
  return useQuery({
    queryKey: ["profile-thumbnail", viewerId, personId, scopeUrl?.split("?")[0]],
    enabled: viewerId != null && personId != null && !!scopeUrl,
    staleTime: 30_000,
    refetchInterval: 30_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const { data, status } = await api.get(scopeUrl, {
        baseURL: "",
        params: { thumbnail: true },
        headers: { Accept: "image/png" },
        responseType: "blob",
        signal,
      });
      return status === 204 ? null : data;
    },
  });
}
