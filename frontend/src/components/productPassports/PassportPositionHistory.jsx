import { ACTION_LABELS, PASSPORT_LABELS, STOCK_FIELDS_LABELS } from "../../constants/labels";
import { useEffect, useRef, useState } from "react";
import { PassportDialog } from "./PassportDialog";
import { PassportFiles } from "./PassportFiles";
import { PassportCorrectionForm } from "./PassportCorrection";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../context/AuthContext";
import api from "../../api/api";
import { canEditDirection } from "../../utils/userSections";
import {
  formatDate,
  formatFullName,
  passportNodeSubtitle,
} from "../../utils/formatters";

/** Показывает историю позиции и открывает исправление паспорта */
export function PassportPositionHistory({ passportId, node }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const correctionRef = useRef(null);

  useEffect(() => {
    if (!editing) return;
    correctionRef.current?.scrollIntoView({
      block: "start",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  }, [editing]);

  const history = useQuery({
    queryKey: ["product-passports", passportId, node.id, "history"],
    queryFn: async () =>
      (
        await api.get(
          `/product-passports/${passportId}/nodes/${node.id}/history`,
        )
      ).data,
    enabled: open,
  });
  const historyFiles = useQuery({
    queryKey: ["passport-files", passportId, node.id, "history"],
    queryFn: async ({ signal }) =>
      (
        await api.get(
          `/product-passports/${passportId}/nodes/${node.id}/file-history`,
          { signal },
        )
      ).data,
    enabled: open,
    staleTime: 30000,
  });
  return (
    <div className="mt-5 space-y-3 border-t border-slate-200 pt-4">
      <div className="flex flex-wrap gap-3 text-xs font-bold text-indigo-700">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-lg border border-indigo-200 px-3 py-2"
        >
          История
        </button>
        {canEditDirection(user, node.direction || "loco") && (
          <button
            type="button"
            onClick={() => setEditing(!editing)}
            className="rounded-lg border border-slate-200 px-3 py-2"
          >
            {editing ? ACTION_LABELS.cancel : PASSPORT_LABELS.edit}
          </button>
        )}
      </div>
      <PassportFiles passportId={passportId} nodeId={node.id} />
      {editing && (
        <div ref={correctionRef} className="scroll-mt-3">
          <PassportCorrectionForm
            passportId={passportId}
            node={node}
            onSaved={() => setEditing(false)}
          />
        </div>
      )}
      {open && (
        <PassportDialog
          title="История изменений"
          subtitle={passportNodeSubtitle(node)}
          wide
          onClose={() => setOpen(false)}
        >
          {history.isLoading ? (
            <p role="status" className="p-6 text-sm text-slate-600">
              Загрузка истории…
            </p>
          ) : history.isError ? (
            <p role="alert" className="p-6 text-sm text-red-700">
              Не удалось загрузить историю{" "}
              <button
                type="button"
                className="underline"
                onClick={() => history.refetch()}
              >
                {ACTION_LABELS.retry}
              </button>
            </p>
          ) : !history.data?.length ? (
            <p className="p-6 text-sm text-slate-600">Изменений не было</p>
          ) : (
            <table className="w-full min-w-230 table-fixed text-center text-sm [&_td]:align-middle [&_th]:align-middle">
              <thead className="sticky top-0 z-10 bg-slate-100 text-xs font-bold text-slate-600">
                <tr>
                  <th scope="col" className="w-[13%] px-4 py-3">
                    {STOCK_FIELDS_LABELS.changedAt}
                  </th>
                  <th scope="col" className="w-[15%] px-4 py-3">
                    Основание
                  </th>
                  <th scope="col" className="w-[18%] px-4 py-3">
                    До изменения
                  </th>
                  <th scope="col" className="w-[18%] px-4 py-3">
                    После изменения
                  </th>
                  <th scope="col" className="w-[21%] px-4 py-3">
                    Неисправность / причина
                  </th>
                  <th scope="col" className="w-[15%] px-4 py-3">
                    Автор
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {history.data.map((event) => (
                  <HistoryRow
                    key={event.id}
                    event={event}
                    passportId={passportId}
                    nodeId={node.id}
                    fileContexts={historyFiles.data?.[event.id]}
                    historyLoading={historyFiles.isLoading}
                    historyError={historyFiles.isError}
                    retryHistory={() => historyFiles.refetch()}
                  />
                ))}
              </tbody>
            </table>
          )}
        </PassportDialog>
      )}
    </div>
  );
}

/** Показывает одно изменение позиции отдельной строкой истории */
function HistoryRow({
  event,
  passportId,
  nodeId,
  fileContexts,
  historyLoading,
  historyError,
  retryHistory,
}) {
  const restored = event.kind === "historical_replacement";
  const manual = event.kind === "manual_correction";
  const dateLabel = restored
    ? event.case_snapshot?.date_label || "Дата неизвестна"
    : manual
      ? new Date(event.recorded_at).toLocaleString("ru-RU")
      : formatDate(event.date);
  const reason = manual
    ? event.case_snapshot?.removed_instance_correction
      ? "Исправление снятой детали"
      : "Ручное исправление"
    : restored
      ? "Восстановленная замена"
      : `Случай №${event.display_number ?? event.case_snapshot?.display_number ?? "—"}`;
  const author = manual
    ? event.actor_name
    : restored
      ? "Восстановлено по комментариям к сверке"
      : event.case_snapshot?.creator_name;

  return (
    <tr className="even:bg-slate-100/70">
      <td className="px-4 py-4 font-semibold">{dateLabel}</td>
      <td className="px-4 py-4 font-semibold text-indigo-700">{reason}</td>
      <td className="relative px-10 py-4">
        <HistoryEquipment state={event.before} />
        {!event.case_snapshot?.removed_instance_correction && (
          <PassportFiles
            passportId={passportId}
            nodeId={nodeId}
            eventId={event.id}
            side="before"
            context={fileContexts?.before}
            compact
            historyLoading={historyLoading}
            historyError={historyError}
            retryHistory={retryHistory}
          />
        )}
        <svg
          aria-hidden="true"
          viewBox="0 0 32 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="absolute top-1/2 right-0 h-5 w-8 translate-x-1/2 -translate-y-1/2 text-black"
        >
          <path d="M3 10h26m-6-6 6 6-6 6" />
        </svg>
      </td>
      <td className="px-4 py-4">
        <HistoryEquipment state={event.after} />
        {!event.case_snapshot?.removed_instance_correction && (
          <PassportFiles
            passportId={passportId}
            nodeId={nodeId}
            eventId={event.id}
            side="after"
            context={fileContexts?.after}
            compact
            historyLoading={historyLoading}
            historyError={historyError}
            retryHistory={retryHistory}
          />
        )}
      </td>
      <td className="space-y-1 px-4 py-4 wrap-break-word whitespace-pre-wrap">
        {event.case_snapshot?.malfunction && (
          <p>{event.case_snapshot.malfunction}</p>
        )}
        {event.reason && <p>{event.reason}</p>}
        {!event.reason && !event.case_snapshot?.malfunction && "—"}
      </td>
      <td
        className="px-4 py-4 wrap-break-word"
        title={restored ? undefined : author}
      >
        {restored ? author : author ? formatFullName(author) : "Не указан"}
      </td>
    </tr>
  );
}

/** Показывает номер и дату экземпляра до или после изменения */
function HistoryEquipment({ state }) {
  return (
    <div className="space-y-1 wrap-break-word">
      <p>{state.equipment_name?.replaceAll("_", " ") || "—"}</p>
      <p className="font-bold">№ {state.serial_number || "—"}</p>
      {state.manufacture_date_text && (
        <p className="text-slate-600">({state.manufacture_date_text})</p>
      )}
    </div>
  );
}
