import { ACTION_LABELS } from "../../constants/labels";
import { CountBadge } from "../common/CountBadge";
import { Filter, Plus, ArrowUpDown, X, Download } from "lucide-react";
import { CaseNumberSearch } from "./CaseNumberSearch";

/** Общая панель управления списком случаев обоих направлений */
export function DashboardToolbar({
  direction = "loco",
  activeCount = 0,
  onOpenFilters,
  handleClearAllFilters,
  sortOrder,
  onSort,
  quickCaseNumber,
  onCaseNumberChange,
  totalCount,
  restricted = false,
  handleExport,
  isExporting = false,
  canCreate,
  onCreate,
  createDisabled = false,
}) {
  return (
    <div className="flex w-full shrink-0 items-start justify-between px-2">
      <div className="flex flex-col gap-2">
        {/* БЛОК КНОПОК */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Кнопка фильтров */}
          <button
            onClick={onOpenFilters}
            className={`flex items-center justify-center gap-2 h-9 rounded-lg border px-3 py-2.5 text-xs font-bold tracking-wider uppercase shadow-sm transition-all active:scale-95 ${
              activeCount > 0
                ? "border-[#245BC5] bg-[#245BC5] text-white shadow-indigo-200 hover:bg-[#1D4CA8]"
                : "border-indigo-100 bg-indigo-50 text-indigo-600 hover:border-indigo-200 hover:bg-indigo-100"
            }`}
          >
            <Filter
              className={`h-3 w-3 ${activeCount > 0 ? "fill-white" : "fill-indigo-500"}`}
            />
            Параметры поиска
            {activeCount > 0 && <CountBadge count={activeCount} inverted />}
          </button>

          {/* Кнопка очистки фильтров */}
          {activeCount > 0 && (
            <button
              onClick={handleClearAllFilters}
              className="flex items-center justify-center gap-2 h-9 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-bold tracking-wider text-red-600 uppercase shadow-sm transition-all hover:border-red-300 hover:bg-red-100 active:scale-95"
              title="Сбросить все фильтры"
            >
              <X className="h-3.5 w-3.5" />
              Очистить
            </button>
          )}
          {/* Кнопка сортировки */}
          <button
            onClick={onSort}
            className="flex items-center justify-center gap-2 h-9 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold tracking-wider text-slate-600 uppercase shadow-sm transition-all hover:border-slate-300 hover:bg-slate-50 active:scale-95"
          >
            <ArrowUpDown className="h-4 w-4 text-slate-500" />
            {sortOrder === "desc" ? "Сначала новые" : "Сначала старые"}
          </button>

          <CaseNumberSearch
            value={quickCaseNumber}
            direction={direction}
            onChange={onCaseNumberChange}
          />
        </div>

        {/* Счётчик */}
        <p className="px-1 text-[12px] font-bold text-slate-600 uppercase">
          Всего записей:{" "}
          <span className="font-black tracking-[0.02em] text-indigo-600">{totalCount}</span>
        </p>
      </div>

      {/* ПРАВЫЙ БЛОК КНОПОК */}
      <div className="flex items-center gap-3">
        {/* Кнопка экспорта в Excel */}
        {!restricted && (
          <button
            onClick={handleExport}
            disabled={isExporting}
            className={`flex items-center justify-center gap-2 h-9 rounded-lg border px-3 py-2.5 text-xs font-bold tracking-wider uppercase shadow-sm transition-all active:scale-95 ${
              isExporting
                ? "cursor-not-allowed border-gray-200 bg-gray-100 text-gray-400"
                : "border-green-200 bg-green-50 text-green-700 hover:border-green-300 hover:bg-green-100"
            }`}
          >
            {isExporting ? (
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-green-700 border-t-transparent"></div>
            ) : (
              <Download className="h-4 w-4" />
            )}
            {isExporting ? "Экспорт..." : "Экспорт в Excel"}
          </button>
        )}

        {/* Кнопка создания */}
        {canCreate && (
          <button
            onClick={onCreate}
            disabled={createDisabled}
            className="flex items-center gap-2 h-9 rounded-lg bg-[#245BC5] px-3 py-2.5 text-xs font-bold tracking-wider text-white uppercase shadow-lg shadow-indigo-100 transition-all hover:bg-[#1D4CA8] hover:shadow-indigo-200 active:scale-95"
          >
            <Plus className="h-4 w-4 stroke-[3px]" />
            {ACTION_LABELS.create}
          </button>
        )}
      </div>
    </div>
  );
}
