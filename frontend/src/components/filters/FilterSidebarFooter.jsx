import { ACTION_LABELS, SEARCH_LABELS } from "../../constants/labels";
import { LoaderCircle, RotateCcw, X } from "lucide-react";

import { formatCaseCount } from "../../utils/formatters";

export const FilterSidebarFooter = ({
  onApply,
  onReset,
  onClose,
  hasChanges,
  hasErrors,
  isLoading = false,
  resultCount,
}) => {
  const hasNoResults = resultCount === 0;
  const disabled = !hasChanges || hasErrors || isLoading || hasNoResults;
  const label = hasErrors ? "Ошибка" : !hasChanges ? ACTION_LABELS.apply : hasNoResults
    ? SEARCH_LABELS.zeroCases
    : Number.isInteger(resultCount)
      ? `Показать ${formatCaseCount(resultCount)}`
      : ACTION_LABELS.apply;
  return (
    <div className="border-t border-slate-100 bg-slate-100 px-8 pt-2 pb-4">
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={onReset}
          className="flex h-9 flex-1 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-500 transition-all hover:bg-red-50 hover:text-red-600 active:scale-[0.98]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          ОЧИСТИТЬ
        </button>

        <button
          onClick={onClose}
          className="flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-500 transition-all hover:bg-slate-50 active:scale-[0.98]"
        >
          <X className="h-3.5 w-3.5" />
          ЗАКРЫТЬ
        </button>

        <button
          onClick={onApply}
          disabled={disabled}
          aria-busy={isLoading}
          aria-label={isLoading ? "Подсчёт случаев" : label}
          className={`flex min-h-9 min-w-max flex-2 items-center justify-center rounded-lg px-3 py-2 text-xs font-bold tracking-wide text-white uppercase shadow-md transition-all ${
            disabled
              ? "cursor-not-allowed bg-slate-300 opacity-80 shadow-none"
              : "bg-[#245BC5] shadow-indigo-100 hover:bg-[#1D4CA8] active:scale-[0.98]"
          }`}
        >
          {isLoading ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : label}
        </button>
      </div>
    </div>
  );
};
