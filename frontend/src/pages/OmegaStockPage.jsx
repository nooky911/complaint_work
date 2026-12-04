import { SectionPageHeader } from "../components/shared/SectionPageHeader";
import { useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ListFilter,
  RotateCcw,
  Truck,
  Warehouse,
} from "lucide-react";
import { useNavigate, useLocation } from "react-router-dom";

import { StockDocumentTable } from "../components/omegaStock/StockDocumentTable";
import {
  STOCK_DOCUMENT_TYPES,
  STOCK_ITEM_COLUMNS,
} from "../constants/omegaStockConfig";
import { SearchableSelect } from "../components/inputs/index.jsx";
import {
  useOmegaStockDocuments,
  useOmegaStockFilterOptions,
} from "../hooks/api/useOmegaStockApi";

import { useDebouncedValue } from "../hooks/useDebounce";

const ICONS = {
  receipts: ArrowDownToLine,
  inplant: Truck,
  outbound: ArrowUpFromLine,
};
const PAGE_SIZE = 50;

function StockContentSelect({ kind, column, filters, draft, onChange }) {
  const [opened, setOpened] = useState(false);
  const [search, setSearch] = useState("");
  const prefix = useDebouncedValue(search.trim().slice(0, 100), 300);
  const otherValues = { ...draft };
  delete otherValues[column.key];
  const {
    data = [],
    isFetching,
    isError,
    refetch,
  } = useOmegaStockFilterOptions(
    kind,
    column.key,
    filters,
    opened && prefix.length >= 2,
    false,
    undefined,
    otherValues,
    true,
    prefix,
  );
  const value = draft[column.key] ?? null;
  const waitingForSearch = search.trim().slice(0, 100) !== prefix;
  const matchingValues = prefix.length >= 2 && !waitingForSearch ? data : [];
  const values =
    value && !matchingValues.includes(value)
      ? [value, ...matchingValues]
      : matchingValues;
  return (
    <SearchableSelect
      className="min-w-0"
      optionClassName="font-normal"
      label={column.title}
      placeholder={
        column.key === "nomenclature"
          ? "Введите название"
          : "Введите начало номера"
      }
      options={values.map((name) => ({ id: name, name }))}
      value={value}
      onChange={onChange}
      onOpen={() => {
        setSearch("");
        setOpened(true);
      }}
      onSearchChange={setSearch}
      isLoading={search.trim().length >= 2 && (waitingForSearch || isFetching)}
      loadError={!waitingForSearch && prefix.length >= 2 && isError}
      emptyMessage={
        search.trim().length < 2
          ? "Введите минимум 2 символа"
          : "Нет совпадений"
      }
      loadErrorMessage="Не удалось загрузить значения"
      onRetry={() => refetch()}
    />
  );
}

export default function OmegaStockPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = ["/train", "/dashboard"].includes(location.state?.returnTo)
    ? location.state.returnTo
    : "/";
  const [kind, setKind] = useState(null);
  const [page, setPage] = useState(1);
  const [expandedDocumentId, setExpandedDocumentId] = useState(null);
  const [filters, setFilters] = useState({});
  const [contentOpen, setContentOpen] = useState(false);
  const [contentDraft, setContentDraft] = useState({});
  const [contentFilters, setContentFilters] = useState({});
  const hasContentFilters = Object.keys(contentFilters).length > 0;
  const [sort, setSort] = useState(null);
  const selectedType = STOCK_DOCUMENT_TYPES.find((type) => type.key === kind);
  const {
    data: loadedDocuments = [],
    isLoading,
    isError,
    error,
  } = useOmegaStockDocuments(
    kind,
    page,
    PAGE_SIZE,
    filters,
    sort,
    contentFilters,
  );
  const documents = loadedDocuments.slice(0, PAGE_SIZE);
  const hasNextPage = loadedDocuments.length > PAGE_SIZE;

  const selectKind = (nextKind) => {
    setKind(nextKind);
    setPage(1);
    setExpandedDocumentId(null);
    setFilters({});
    setSort(null);
    setContentOpen(false);
    setContentDraft({});
    setContentFilters({});
  };

  const applySort = (column) => {
    setSort((current) => ({
      column,
      direction:
        current?.column === column && current.direction === "asc"
          ? "desc"
          : "asc",
    }));
    setPage(1);
    setExpandedDocumentId(null);
  };

  const applyFilter = (column, selection) => {
    setFilters((current) => {
      const next = { ...current };
      if (selection) next[column] = selection;
      else delete next[column];
      return next;
    });
    setPage(1);
    setExpandedDocumentId(null);
  };

  const applyContentFilters = (event) => {
    event.preventDefault();
    setContentFilters(contentDraft);
    setPage(1);
    setExpandedDocumentId(null);
  };

  const errorMessage =
    typeof error?.response?.data?.detail === "string"
      ? error.response.data.detail
      : "Не удалось загрузить документы из Omega";

  return (
    <div className="flex h-full min-w-0 flex-col">
      <SectionPageHeader
        title={selectedType?.title ?? "Склад"}
        onBack={() => (kind ? selectKind(null) : navigate(returnTo))}
      />

      <div
        className={`min-h-0 flex-1 overflow-auto bg-gray-50 ${kind ? "px-2 py-6" : "p-6"}`}
      >
        <div
          className={`mx-auto flex w-full min-w-0 flex-col gap-5 ${
            kind ? "max-w-none" : "max-w-7xl"
          }`}
        >
          {!kind ? (
            <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
              <div className="mb-5 flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <Warehouse className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900">
                    Выберите вид документов
                  </h2>
                  <p className="text-xs text-slate-500">
                    Сведения загружаются из Omega для просмотра
                  </p>
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                {STOCK_DOCUMENT_TYPES.map((type) => {
                  const Icon = ICONS[type.key];
                  return (
                    <button
                      key={type.key}
                      type="button"
                      onClick={() => selectKind(type.key)}
                      className="group flex flex-col items-start gap-3 rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-indigo-300 hover:bg-indigo-50"
                    >
                      <div className="rounded-lg bg-indigo-50 p-2 text-indigo-600 group-hover:bg-white">
                        <Icon className="h-5 w-5" />
                      </div>
                      <span className="text-sm font-black text-slate-900">
                        {type.title}
                      </span>
                      <span className="text-xs leading-5 text-slate-500">
                        {type.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : (
            <section className="min-w-0 rounded-xl border border-gray-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
                <div>
                  <h2 className="text-sm font-black text-slate-900">
                    {selectedType.title}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Нажмите на строку, чтобы открыть состав документа
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFilters({});
                      setContentDraft({});
                      setContentFilters({});
                      setPage(1);
                      setExpandedDocumentId(null);
                    }}
                    disabled={
                      Object.keys(filters).length === 0 &&
                      !hasContentFilters &&
                      !Object.values(contentDraft).some(Boolean)
                    }
                    className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Сбросить фильтры
                  </button>
                  <button
                    type="button"
                    onClick={() => setContentOpen((current) => !current)}
                    aria-expanded={contentOpen}
                    aria-controls="stock-content-filter"
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold text-blue-800 transition-colors active:bg-blue-500/30 ${
                      contentOpen
                        ? "border-blue-300 bg-blue-500/20 hover:bg-blue-500/25"
                        : hasContentFilters
                          ? "border-blue-300 bg-blue-500/15 hover:bg-blue-500/20"
                          : "border-blue-200 bg-blue-500/10 hover:bg-blue-500/15"
                    }`}
                  >
                    <ListFilter className="h-3.5 w-3.5" aria-hidden="true" />
                    Фильтр по содержанию
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${contentOpen ? "rotate-180" : ""}`}
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </div>

              {contentOpen && (
                <form
                  id="stock-content-filter"
                  onSubmit={applyContentFilters}
                  className="border-b border-slate-200 bg-slate-50 px-5 py-4"
                >
                  <div className="flex flex-col items-center gap-3 lg:flex-row lg:items-end">
                    <div className="grid w-full min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3 lg:flex-1">
                      {STOCK_ITEM_COLUMNS[kind]
                        .filter((column) => column.filterable)
                        .map((column) => (
                          <StockContentSelect
                            key={column.key}
                            kind={kind}
                            column={column}
                            filters={filters}
                            draft={contentDraft}
                            onChange={(value) =>
                              setContentDraft((current) => {
                                const next = { ...current };
                                if (value) next[column.key] = value;
                                else delete next[column.key];
                                return next;
                              })
                            }
                          />
                        ))}
                    </div>
                    <button
                      type="submit"
                      className="inline-flex h-9.5 shrink-0 items-center justify-center rounded-lg bg-indigo-600 px-4 text-xs font-bold text-white hover:bg-indigo-700"
                    >
                      Применить
                    </button>
                  </div>
                </form>
              )}

              {isLoading ? (
                <div className="flex h-56 items-center justify-center gap-3 text-xs font-black tracking-wider text-slate-400 uppercase">
                  <div className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
                  Загрузка документов...
                </div>
              ) : isError ? (
                <div className="m-5 rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-600">
                  {errorMessage}
                </div>
              ) : (
                <StockDocumentTable
                  kind={kind}
                  documents={documents}
                  expandedDocumentId={expandedDocumentId}
                  onSelect={(documentId) =>
                    setExpandedDocumentId((current) =>
                      current === documentId ? null : documentId,
                    )
                  }
                  filters={filters}
                  contentFilters={contentFilters}
                  onFilterChange={applyFilter}
                  sort={sort}
                  onSortChange={applySort}
                />
              )}

              {!isError && !isLoading && (page > 1 || hasNextPage) && (
                <div className="flex items-center justify-end gap-3 border-t border-slate-100 px-5 py-3 text-xs font-bold text-slate-600">
                  <button
                    type="button"
                    onClick={() => {
                      setPage((current) => current - 1);
                      setExpandedDocumentId(null);
                    }}
                    disabled={page === 1}
                    aria-label="Предыдущая страница"
                    className="rounded-lg p-2 hover:bg-slate-100 disabled:opacity-30"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  Страница {page}
                  <button
                    type="button"
                    onClick={() => {
                      setPage((current) => current + 1);
                      setExpandedDocumentId(null);
                    }}
                    disabled={!hasNextPage}
                    aria-label="Следующая страница"
                    className="rounded-lg p-2 hover:bg-slate-100 disabled:opacity-30"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
