import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import api from "../../api/api";

export const PASSPORTS_CHANGED_EVENT = "passport-composition-changed";

function checkPassportComposition(ids = null) {
  window.dispatchEvent(new CustomEvent(PASSPORTS_CHANGED_EVENT, { detail: ids }));
}

function affectedQuery(queryKey, direction) {
  const [key, variant, section] = queryKey;
  if (["files", "task-center", "case-tasks", "notifications"].includes(key)) return true;
  if (key === "case-control" && section == null) return true;
  if (key === "profile-case-stats" || key === "case-control") return section === direction;
  if (key === "dynamicFilterOptions") return variant === direction;
  if (key === "cases" && variant === "display-numbers") {
    return section === direction;
  }
  return direction === "train"
    ? ["train-cases", "train-filter-options", "train-case-detail"].includes(key)
    : ["cases", "case", "restricted-case"].includes(key) ||
        (key === "filter-options" && variant === "static");
}

export async function refreshCaseQueries(client, direction) {
  const matching = {
    predicate: ({ queryKey }) => affectedQuery(queryKey, direction),
  };
  await client.cancelQueries(matching);
  return client.invalidateQueries(matching);
}

export function useCaseEvents(direction, userId) {
  const client = useQueryClient();

  useEffect(() => {
    if (userId == null) return;

    let source;
    let refreshTimer;
    let retryTimer;
    let fallbackTimer;
    const scheduleRefresh = () => {
      if (refreshTimer != null) return;
      refreshTimer = window.setTimeout(() => {
        refreshTimer = undefined;
        void refreshCaseQueries(client, direction);
      }, 250);
    };

    const connect = () => {
      source = new EventSource(
        api.getUri({ url: "/case-events", params: { direction } }),
      );
      source.onopen = () => {
        window.clearInterval(fallbackTimer);
        fallbackTimer = undefined;
        scheduleRefresh();
        checkPassportComposition();
      };
      source.addEventListener("cases-changed", scheduleRefresh);
      source.addEventListener("passports-changed", (event) => {
        checkPassportComposition(JSON.parse(event.data));
      });
      source.onerror = () => {
        source.close();
        if (fallbackTimer == null) {
          scheduleRefresh();
          fallbackTimer = window.setInterval(() => {
            scheduleRefresh();
            checkPassportComposition();
          }, 15_000);
        }
        retryTimer = window.setTimeout(connect, 5_000);
      };
    };

    connect();
    return () => {
      source?.close();
      window.clearTimeout(refreshTimer);
      window.clearTimeout(retryTimer);
      window.clearInterval(fallbackTimer);
    };
  }, [client, direction, userId]);
}
