import { useEffect, useRef } from "react";
import api, { newRequestId } from "../api/api";

const HEARTBEAT_MS = 30_000;

function releaseOnExit(path, headers) {
  return fetch(`${api.defaults.baseURL}${path}`, {
    method: "POST",
    credentials: "include",
    keepalive: true,
    headers,
  }).catch(() => {});
}

/** Аренда принадлежит одному открытию формы, а не пользователю или вкладке. */
export function useCaseLease({
  caseId,
  editing,
  lockPath,
  heartbeatPath,
  unlockPath,
  saving = false,
  onError,
}) {
  const active = useRef(null);
  const state = useRef({ saving, onError });
  useEffect(() => {
    state.current = { saving, onError };
  }, [saving, onError]);

  const acquire = async (request) => {
    if (active.current) return null;
    const headers = { "X-Case-Lease": newRequestId() };
    const lease = { headers, checkedAt: Date.now() };
    active.current = lease;
    try {
      const fresh = request
        ? await request(headers)
        : (await api.post(lockPath, null, { headers })).data;
      if (active.current !== lease) {
        // Карточку закрыли, пока сервер выдавал блокировку.
        void releaseOnExit(unlockPath, headers);
        return null;
      }
      return fresh;
    } catch (error) {
      if (active.current === lease) active.current = null;
      throw error;
    }
  };

  const forSave = async () => {
    const lease = active.current;
    if (!lease) throw new Error("Случай не открыт на редактирование");
    // После сна вкладки проверяем доступ заново, не меняя исходную ревизию формы.
    if (lease.lost || Date.now() - lease.checkedAt >= HEARTBEAT_MS) {
      await api.post(lockPath, null, { headers: lease.headers });
      if (active.current !== lease) {
        void releaseOnExit(unlockPath, lease.headers);
        throw new Error("Редактирование уже завершено");
      }
      lease.lost = false;
      lease.checkedAt = Date.now();
    }
    return lease.headers;
  };

  const finish = () => {
    const lease = active.current;
    active.current = null;
    return lease?.headers;
  };

  useEffect(() => {
    if (!caseId) return;
    const release = (event) => {
      if (event?.persisted) return;
      const headers = finish();
      if (headers) void releaseOnExit(unlockPath, headers);
    };
    window.addEventListener("pagehide", release);
    return () => {
      window.removeEventListener("pagehide", release);
      release();
    };
  }, [caseId, unlockPath]);

  useEffect(() => {
    const lease = active.current;
    if (!caseId || !editing || !lease) return;
    let pending = false;
    const renew = async () => {
      if (active.current !== lease || pending || lease.lost) return;
      pending = true;
      try {
        await api.post(heartbeatPath, null, { headers: lease.headers });
        lease.checkedAt = Date.now();
      } catch (error) {
        if (active.current !== lease) return;
        lease.checkedAt = 0;
        if (error.response?.status === 423) lease.lost = true;
        if (!state.current.saving) state.current.onError?.(error);
      } finally {
        pending = false;
      }
    };
    const timer = setInterval(renew, HEARTBEAT_MS);
    window.addEventListener("pageshow", renew);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pageshow", renew);
    };
  }, [caseId, editing, heartbeatPath]);

  return { acquire, forSave, finish };
}
