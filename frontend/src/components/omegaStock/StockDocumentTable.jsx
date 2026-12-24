import { AnimatedCollapse } from "../common/AnimatedCollapse";
import { ACTION_LABELS } from "../../constants/labels";
import { Fragment } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
} from "lucide-react";

import { STOCK_DOCUMENT_COLUMNS } from "../../constants/omegaStockConfig";
import { formatOmegaStockValue } from "../../utils/omegaStockFormatters";
import { StockColumnFilter } from "./StockColumnFilter";
import { StockDocumentDetails } from "./StockDocumentDetails";

export function StockDocumentTable({
  kind,
  documents,
  expandedDocumentId,
  onSelect,
  filters,
  contentFilters,
  onFilterChange,
  sort,
  onSortChange,
}) {
  const columns = STOCK_DOCUMENT_COLUMNS[kind];

  return (
    <div className="w-full">
      <table className="w-full table-auto border-collapse text-left text-xs">
        <colgroup>
          <col span={columns.length} />
          <col className="w-8" />
        </colgroup>
        <thead className="sticky top-0 z-10 bg-slate-200 text-[12px] font-bold tracking-wide text-slate-700 uppercase shadow-[0_-3px_8px_-2px_rgba(15,23,42,0.18),0_4px_8px_-2px_rgba(15,23,42,0.22)]">
          <tr>
            {columns.map((column) => {
              return (
                <th
                  key={column.key}
                  aria-sort={
                    sort?.column === column.key
                      ? sort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                  className="max-w-64 border-y-2 border-slate-400 bg-slate-200 px-2 py-2 text-center align-middle"
                >
                  <div className="relative flex items-center justify-center">
                    <StockColumnFilter
                      kind={kind}
                      column={column}
                      filters={filters}
                      contentFilters={contentFilters}
                      onChange={(selection) =>
                        onFilterChange(column.key, selection)
                      }
                    >
                      <span className="block leading-4 wrap-break-word">
                        {column.title}
                      </span>
                    </StockColumnFilter>
                    <button
                      type="button"
                      onClick={() => onSortChange(column.key)}
                      aria-label={`Сортировать: ${column.title}`}
                      title={`Сортировать: ${column.title}`}
                      className="absolute top-1/2 right-0 -translate-y-1/2 rounded p-0.5 text-slate-500 hover:bg-indigo-100 hover:text-indigo-700"
                    >
                      {sort?.column !== column.key ? (
                        <ArrowUpDown className="h-3 w-3" />
                      ) : sort.direction === "asc" ? (
                        <ArrowUp className="h-3 w-3" />
                      ) : (
                        <ArrowDown className="h-3 w-3" />
                      )}
                    </button>
                  </div>
                </th>
              );
            })}
            <th className="w-8 border-y-2 border-slate-400 bg-slate-200 px-1 py-3" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {documents.length === 0 && (
            <tr>
              <td
                colSpan={columns.length + 1}
                className="h-56 px-6 text-center text-sm text-slate-500"
              >
                Документов по выбранным фильтрам нет
              </td>
            </tr>
          )}
          {documents.map((document) => {
            const expanded = expandedDocumentId === document.document_id;
            return (
              <Fragment key={document.document_id}>
                <tr
                  role="button"
                  tabIndex={0}
                  aria-expanded={expanded}
                  onClick={() => onSelect(document.document_id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelect(document.document_id);
                    }
                  }}
                  className={`cursor-pointer text-slate-900 transition-colors focus:outline-none ${expanded ? "bg-indigo-50 font-semibold" : "bg-white font-normal hover:bg-indigo-50 focus:bg-indigo-50"}`}
                  aria-label={`${expanded ? ACTION_LABELS.collapse : ACTION_LABELS.expand} документ №${document.number ?? document.document_id}`}
                >
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className="max-w-64 px-2 py-2 text-center align-top leading-5 wrap-break-word"
                    >
                      {formatOmegaStockValue(
                        document[column.key],
                        column.format,
                      )}
                    </td>
                  ))}
                  <td className="w-8 px-1 py-2 text-center text-indigo-500">
                    {expanded ? (
                      <ChevronDown className="mx-auto h-4 w-4" />
                    ) : (
                      <ChevronRight className="mx-auto h-4 w-4" />
                    )}
                  </td>
                </tr>
                <tr className="has-[td:empty]:hidden">
                  <td colSpan={columns.length + 1} className="max-w-0 p-0">
                    <AnimatedCollapse open={expanded}>
                      <StockDocumentDetails kind={kind} document={document} />
                    </AnimatedCollapse>
                  </td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
