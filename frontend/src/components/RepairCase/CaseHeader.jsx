import { SupplierBadgeContent } from "../common/SupplierBadgeContent";
import { CASE_VIEW_LABELS } from "../../constants/labels";
import { caseOwnerPhotoUrl } from "../../hooks/api/useProfilePhoto";
import ShortUserName from "../common/ShortUserName";
import { useLayoutEffect, useRef } from "react";
import { canAssignCaseOwner } from "../../utils/userSections";
import { Calendar, X } from "lucide-react";
import {
  getText,
  formatFullName,
  formatDate,
  formatBusinessDateTime,
  getCaseResponsible,
} from "../../utils/formatters";

export const CaseHeader = ({
  repairCase,
  displayId,
  status,
  isEditing,
  references,
  editData,
  supplierPreview,
  ownerError = false,
  onClose,
  currentUser,
  users,
  updateField,
}) => {
  const StatusIcon = status?.icon;
  const direction = repairCase.direction === "train" ? "train" : "loco";
  const isLoco = direction === "loco";
  const selectingOwner = isEditing && currentUser?.role === "superadmin";
  const teamOwned = isLoco && repairCase.edit_team_id != null;
  const person = getCaseResponsible(repairCase);
  const creatorName =
    repairCase.created_by_name ||
    (repairCase.created_by_id === person.id ? person.name : undefined);
  const owners = (users || []).filter((user) =>
    canAssignCaseOwner(user, direction),
  );
  const preview = direction === "loco" && isEditing ? supplierPreview : null;
  let supplierName = getText(repairCase.supplier);
  if (isEditing) {
    supplierName = "—";
    if (preview?.failed) {
      supplierName = "Не удалось определить";
    } else if (direction === "train" || preview) {
      supplierName =
        references?.suppliers?.find((s) => s.id === editData?.supplier_id)
          ?.name || "—";
    }
  }

  const headerRef = useRef(null);
  const supplierRef = useRef(null);
  const supplierPosition = useRef(null);
  const supplierAnimation = useRef(null);
  useLayoutEffect(() => {
    const header = headerRef.current;
    const dialog = header?.closest("[data-case-window]");
    if (!header || !dialog) return;
    /** Расширяет окно до естественной ширины шапки в пределах экрана */
    const resize = () => {
      const measure = header.cloneNode(true);
      measure.removeAttribute("id");
      measure.setAttribute("aria-hidden", "true");
      measure.inert = true;
      Object.assign(measure.style, {
        position: "fixed",
        visibility: "hidden",
        pointerEvents: "none",
        width: "max-content",
        maxWidth: "none",
        whiteSpace: "nowrap",
        left: "-100000px",
        top: "0",
      });
      header.parentElement.appendChild(measure);
      const width = Math.ceil(measure.getBoundingClientRect().width) + 2;
      measure.remove();
      dialog.style.width = `min(max(56rem, ${width}px), calc(100vw - 2rem))`;
      dialog.style.maxWidth = "calc(100vw - 2rem)";
    };
    resize();
    const supplier = supplierRef.current;
    const previous = supplierPosition.current;
    const changedMode = previous && previous.selectingOwner !== selectingOwner;
    if (
      supplier &&
      (changedMode || supplierAnimation.current?.playState !== "running")
    ) {
      const currentX = supplier.getBoundingClientRect().left;
      supplierAnimation.current?.cancel();
      const nextX = supplier.getBoundingClientRect().left;
      supplierPosition.current = { x: nextX, selectingOwner };
      if (
        changedMode &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        const offset = previous.x - nextX + currentX - nextX;
        if (Math.abs(offset) > 1) {
          supplierAnimation.current = supplier.animate(
            [
              { transform: `translateX(${offset}px)` },
              { transform: "translateX(0)" },
            ],
            { duration: 180, easing: "ease-out" },
          );
        }
      }
    }
    globalThis.addEventListener("resize", resize);
    let active = true;
    document.fonts?.ready.then(() => {
      if (active) resize();
    });
    return () => {
      active = false;
      globalThis.removeEventListener("resize", resize);
    };
  });

  return (
    <div
      ref={headerRef}
      className="flex items-center justify-between gap-4 border-b border-gray-200 bg-white px-6 py-2"
    >
      <div className="flex items-center gap-4">
        <span className="text-[16px] font-bold text-slate-800">
          #{displayId}
        </span>
        {status && (
          <div
            className={`flex items-center gap-2 rounded-lg px-3 py-1 text-[11px] font-bold tracking-wide uppercase shadow-sm ${status.style}`}
          >
            {StatusIcon && <StatusIcon className="h-4 w-4" />}
            {repairCase.status || repairCase.calculated_status || "Неизвестно"}
          </div>
        )}
      </div>

      <div className="flex items-center gap-3">
        {/* БЛОК ПОСТАВЩИКА */}
        <div
          ref={supplierRef}
          className="flex items-center gap-3 rounded-lg border-2 border-violet-300 bg-linear-to-r from-violet-100 to-fuchsia-100 px-2 py-1 shadow-sm"
        >
          <SupplierBadgeContent name={supplierName} compact />
        </div>

        {/* ФИО И ДАТА */}
        {!currentUser?.restricted_access && (
          <div className="flex flex-col items-start justify-center gap-1 border-l border-gray-100 pl-3">
            {/* ФИО / ВЫБОР ЮЗЕРА */}
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
              {selectingOwner ? (
                <div
                  title={
                    teamOwned
                      ? "Команда и права редактирования не изменятся."
                      : undefined
                  }
                  data-field-invalid={ownerError || undefined}
                  className={`rounded border px-1.5 py-0.5 ${ownerError ? "border-red-500 bg-red-50" : "border-indigo-200 bg-indigo-50/50"}`}
                >
                  <select
                    aria-label={CASE_VIEW_LABELS.responsible}
                    aria-invalid={ownerError || undefined}
                    value={editData?.user_id || ""}
                    onChange={(e) =>
                      updateField(
                        "user_id",
                        e.target.value ? Number(e.target.value) : null,
                      )
                    }
                    className="cursor-pointer bg-transparent outline-none focus:ring-0"
                  >
                    {!owners.some((user) => user.id === editData?.user_id) && (
                      <option value={editData?.user_id || ""} disabled>
                        Выберите
                      </option>
                    )}
                    {owners.map((u) => (
                      <option key={u.id} value={u.id}>
                        {formatFullName(u.full_name)}{" "}
                        {u.id === currentUser?.id ? "(Я)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <span title={CASE_VIEW_LABELS.responsible}>
                  <ShortUserName
                    name={person.name}
                    className={
                      isLoco
                        ? "font-bold text-slate-600"
                        : "font-extrabold text-slate-600"
                    }
                    userId={person.id}
                    photoUrl={caseOwnerPhotoUrl(
                      repairCase.id,
                      person.id,
                      repairCase.owner_avatar_grant,
                    )}
                    fallback={CASE_VIEW_LABELS.system}
                    avatarClassName="size-4 text-slate-400"
                  />
                </span>
              )}
            </div>

            {isLoco && !selectingOwner && repairCase.date_recorded ? (
              <div className="flex items-center gap-1.5 text-[11px] text-gray-400">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                <time
                  dateTime={repairCase.date_recorded}
                  title={
                    creatorName
                      ? `Создал: ${formatFullName(creatorName)}`
                      : undefined
                  }
                >
                  {
                    formatBusinessDateTime(repairCase.date_recorded).split(
                      " ",
                    )[0]
                  }
                </time>
              </div>
            ) : (
              !isLoco && (
                <div className="flex items-center gap-1.5 text-[11px] text-gray-400">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>от {formatDate(repairCase.date_recorded)}</span>
                </div>
              )
            )}
          </div>
        )}

        <button
          onClick={onClose}
          className={`rounded-full p-1 transition-colors hover:bg-gray-100 ${currentUser?.restricted_access ? "ml-2" : "-ml-1"}`}
        >
          <X className="h-5 w-5 text-gray-400" />
        </button>
      </div>
    </div>
  );
};
