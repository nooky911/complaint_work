import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  ACTION_LABELS,
  NAVIGATION_LABELS,
  SEARCH_LABELS,
} from "../../constants/labels";

export function CaseSelectionTable({
  columns,
  data,
  isPending,
  isError,
  refetch,
  page,
  setPage,
  pageSize,
  renderColumn = (column) => column.title,
  renderSelection,
  isSelected,
  renderValue = (item, column) => item[column.key],
  selectionFirst = false,
  cellPaddingClassName = "px-3",
  selectionHeader,
  showPagination = true,
  onSelectRow,
}) {
  return (
    <>
      <div className="max-h-[40vh] overflow-auto border-y border-slate-200">
        <table className="w-full min-w-250 text-center text-sm text-slate-700">
          <thead className="sticky top-0 z-10 bg-slate-200">
            <tr>
              {selectionFirst && (
                <th className="w-10" scope="col">
                  {selectionHeader ?? (
                    <span className="sr-only">{ACTION_LABELS.select}</span>
                  )}
                </th>
              )}
              {columns.map((column) => (
                <th key={column.key} className="py-3 font-bold">
                  {renderColumn(column)}
                </th>
              ))}
              {!selectionFirst && (
                <th className="px-4 py-3">{ACTION_LABELS.select}</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {isPending ? (
              <tr>
                <td colSpan={columns.length + 1} className="p-8 text-slate-600">
                  Загрузка случаев...
                </td>
              </tr>
            ) : isError ? (
              <tr>
                <td colSpan={columns.length + 1} className="p-8 text-red-700">
                  Не удалось загрузить случаи{" "}
                  <button
                    type="button"
                    onClick={() => refetch()}
                    className="underline"
                  >
                    {ACTION_LABELS.retry}
                  </button>
                </td>
              </tr>
            ) : !data?.items.length ? (
              <tr>
                <td colSpan={columns.length + 1} className="p-8 text-slate-600">
                  {SEARCH_LABELS.noCases}
                </td>
              </tr>
            ) : (
              data.items.map((item) => (
                <tr
                  key={item.id}
                  onClick={
                    onSelectRow
                      ? (event) => {
                          if (!event.target.closest("button, input, label, a"))
                            onSelectRow(item);
                        }
                      : undefined
                  }
                  className={`${isSelected(item.id) ? "bg-indigo-50" : "even:bg-slate-50"} ${onSelectRow ? "cursor-pointer hover:bg-blue-50" : ""}`}
                >
                  {selectionFirst && (
                    <td className={`py-3 ${cellPaddingClassName}`}>
                      {renderSelection(item)}
                    </td>
                  )}
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className={`max-w-64 py-3 align-middle wrap-break-word ${cellPaddingClassName}`}
                    >
                      {renderValue(item, column) || "—"}
                    </td>
                  ))}
                  {!selectionFirst && (
                    <td className="px-4 py-3">{renderSelection(item)}</td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {showPagination && (
        <CaseSelectionPagination
          {...{ data, page, setPage, pageSize, isPending }}
          className="justify-end px-5 py-2"
        />
      )}
    </>
  );
}

function CaseSelectionPagination({
  data,
  page,
  setPage,
  pageSize,
  isPending,
  className = "",
}) {
  return (
    <div
      className={`flex flex-wrap items-center gap-3 text-sm text-slate-700 ${className}`}
    >
      <span>Всего: {data?.total ?? "—"}</span>
      <button
        type="button"
        aria-label={NAVIGATION_LABELS.previousPage}
        disabled={page === 1 || isPending}
        onClick={() => setPage(page - 1)}
        className="rounded p-2 hover:bg-slate-100 disabled:opacity-30"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      Страница {page}
      <button
        type="button"
        aria-label={NAVIGATION_LABELS.nextPage}
        disabled={isPending || !data || page * pageSize >= data.total}
        onClick={() => setPage(page + 1)}
        className="rounded p-2 hover:bg-slate-100 disabled:opacity-30"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}
