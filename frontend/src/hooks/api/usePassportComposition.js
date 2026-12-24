import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import api from "../../api/api";
import { PASSPORTS_CHANGED_EVENT } from "./useCaseEvents";

const tokenUrl = (id) => `/product-passports/${id}/composition-token`;

function isEquipmentQuery([root, type, id], passportId) {
  return (
    (root === "product-passports" &&
      ["equipment-options", "replacement-preview"].includes(type) &&
      id === passportId) ||
    (["train-passport", "train-replacement-preview"].includes(root) &&
      type === passportId)
  );
}

export function clearedInstanceFields(roles) {
  return Object.fromEntries([...new Set(roles)].flatMap((role) => [
    [`${role}_quantity`, null],
    [`${role}_serial_number_old`, null],
    [`${role}_manufacture_date_old`, null],
  ]));
}

export function resetLocoPassportInstances(data, updateField) {
  updateField("passport_links", [], {
    ...clearedInstanceFields((data.passport_links || []).map(({ role }) => role)),
    replacement_items: [],
    _passport_status: "loading",
  });
}

/** Отслеживает состав выбранного паспорта, пока пользователь заполняет случай */
export function usePassportComposition(passportId, resetInstances) {
  const client = useQueryClient();
  const active = useRef(null);
  const [notice, setNotice] = useState({ passportId });
  if (notice.passportId !== passportId) setNotice({ passportId });

  useEffect(() => {
    if (!passportId) return;
    const controller = new AbortController();
    const watch = { token: null, generation: 0 };
    active.current = watch;

    const markChanged = () => {
      watch.generation += 1;
      setNotice((current) => current.passportId === passportId && current.refreshing
        ? current
        : { passportId, changed: true });
    };

    const check = ({ detail } = {}) => {
      if (detail && !detail.includes(Number(passportId))) return;
      if (detail) {
        markChanged();
        return;
      }
      void api.get(tokenUrl(passportId), { signal: controller.signal }).then(({ data }) => {
        if (controller.signal.aborted) return;
        if (watch.token === null) watch.token = data;
        if (watch.token !== data) markChanged();
      }).catch(() => {});
    };

    window.addEventListener(PASSPORTS_CHANGED_EVENT, check);
    check();
    return () => {
      controller.abort();
      active.current = null;
      window.removeEventListener(PASSPORTS_CHANGED_EVENT, check);
    };
  }, [passportId]);

  const changed = !!passportId && notice.passportId === passportId && !!notice.changed;

  async function refresh() {
    if (!changed || notice.refreshing || !active.current) return;
    const watch = active.current;
    const generation = watch.generation;
    setNotice({ passportId, changed: true, refreshing: true });
    const matches = ({ queryKey }) => isEquipmentQuery(queryKey, passportId);
    try {
      const { data: token } = await api.get(tokenUrl(passportId));
      await client.cancelQueries({ predicate: matches });
      if (active.current !== watch) return;
      await client.invalidateQueries({
        predicate: ({ queryKey }) => matches({ queryKey }) &&
          !queryKey.includes("replacement-preview") &&
          queryKey[0] !== "train-replacement-preview",
      }, { throwOnError: true });
      if (active.current !== watch) return;
      await client.invalidateQueries({
        predicate: ({ queryKey }) => matches({ queryKey }) &&
          (queryKey[1] === "replacement-preview" || queryKey[0] === "train-replacement-preview"),
        refetchType: "none",
      });
      if (active.current !== watch) return;
      resetInstances();
      watch.token = token;
      setNotice({ passportId, changed: watch.generation !== generation });
    } catch {
      if (active.current === watch) {
        setNotice({ passportId, changed: true, error: true });
      }
    }
  }

  return { changed, refreshing: changed && notice.refreshing, error: changed && notice.error, refresh };
}
