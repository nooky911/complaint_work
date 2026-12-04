import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export function PassportDialog({
  title,
  subtitle,
  wide,
  closeOnDismiss = true,
  closeDisabled = false,
  onClose,
  children,
}) {
  const dialogRef = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return createPortal(
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (closeOnDismiss && !closeDisabled) onClose();
      }}
      onClick={(event) => {
        if (closeOnDismiss && !closeDisabled && event.target === event.currentTarget) onClose();
      }}
      className={`m-auto w-[calc(100%-2rem)] ${wide ? "max-w-6xl" : "max-w-md"} overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/60 backdrop:backdrop-blur-sm`}
    >
      <div className="flex max-h-[85dvh] flex-col">
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-1 text-sm text-black">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            autoFocus
            aria-label="Закрыть окно"
            onClick={onClose}
            disabled={closeDisabled}
            className="shrink-0 rounded-lg p-2 text-slate-500 hover:bg-slate-200 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-500"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 overflow-auto overscroll-contain">
          {children}
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
