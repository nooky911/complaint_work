import { TaskCenterRow } from "./TaskCenterRow";
import { useTaskCenterLayout } from "./useTaskCenterLayout";
import { CountBadge } from "../common/CountBadge";
import { TaskCasePicker } from "./TaskCasePicker";
import { useAuth } from "../../context/AuthContext";
import { SearchableSelect } from "../inputs/index.jsx";
import { CasePagination } from "../shared/CasePagination";
import { UnderlinedTabs } from "../common/UnderlinedTabs";
import { IncomingTaskIcon } from "../common/IncomingTaskIcon";
import {
  FEEDBACK_LABELS,
  REPAIR_FIELDS_LABELS,
  ACTION_LABELS,
  CASE_NOTES_LABELS,
  CASE_VIEW_LABELS,
} from "../../constants/labels";
import {
  formatFullName,
  formatTaskNumber,
} from "../../utils/formatters";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Bell,
  CheckCircle,
  Filter,
  ClipboardList,
  ListTodo,
  Plus,
  RotateCw,
  Send,
  Users,
  X,
} from "lucide-react";
import api from "../../api/api";
import { LocalColumnFilter } from "../common/ColumnFilter";
import { useBusinessDate } from "../../hooks/useBusinessDate";
import { calendarDaysBetween, getBusinessDate } from "../../utils/businessDate";
import ShortUserName from "../common/ShortUserName";

import { SectionHeaderIcon } from "../Components";

import {
  isClosedTaskStatus,
  TASK_STATUS_PRIORITY,
} from "../../hooks/api/useTasksApi";

const tasksPerPage = 10;

const statusNames = {
  overdue: "Просрочено",
  review: CASE_NOTES_LABELS.review,
  active: "В работе",
  rework: CASE_NOTES_LABELS.rework,
  completed: "Завершено",
  terminated: "Прекращено",
};
const taskColumn = { key: "number", title: "Номер задачи" };
const statusColumn = { key: "status", title: "Статусы" };
const rowPriority = (row) =>
  row.kind === "reminder"
    ? row.reminder_read_at
      ? TASK_STATUS_PRIORITY.completed
      : -1
    : TASK_STATUS_PRIORITY[row.status];
const periods = [15, 30, 60, 90, 180];
const tabs = [
  ["all", "Все задачи", ListTodo],
  ["assigned", "Входящие", IncomingTaskIcon],
  ["authored", "Исходящие", Send],
  ["copy", "Копия", Users],
  ["completed", "Завершено", CheckCircle],
  ["reminder", "Мои напоминания", Bell],
];

function inTab(row, tab, userId) {
  if (tab === "all") return true;
  if (row.kind === "reminder") {
    return tab === (row.reminder_read_at ? "completed" : "reminder");
  }
  if (tab === "reminder") return false;
  if (tab === "copy") return row.observing;
  const closed = isClosedTaskStatus(row.status);
  if (tab === "completed") return closed;
  if (closed) return false;
  return tab === "assigned" ? row.assigned : row.author_id === userId;
}

function getFilteredTaskRows({
  items,
  period,
  today,
  tab,
  userId,
  numberFilter,
  statusFilter,
  detailFilters,
}) {
  const matchingRows = items.filter((row) => {
    if (period) {
      if (!row.created_on) return false;
      const age = calendarDaysBetween(row.created_on, today);
      if (age < 0 || age > Number(period)) return false;
    }
    return true;
  });
  const currentTabRows = matchingRows.filter((row) => inTab(row, tab, userId));
  const statusOptions = Object.entries(statusNames)
    .filter(([status]) =>
      currentTabRows.some(
        (row) => row.kind === "task" && row.status === status,
      ),
    )
    .map(([, label]) => label);
  const numberOptions = [
    ...new Set(
      currentTabRows
        .filter((row) => row.task_number != null)
        .map((row) => `№${formatTaskNumber(row.task_number, row.direction)}`),
    ),
  ];
  const detailColumns = [
    {
      key: "case",
      title: CASE_VIEW_LABELS.case,
      entries: (row) =>
        row.display_number == null
          ? [[null, ""]]
          : [[String(row.display_number), `№${row.display_number}`]],
    },
    {
      key: "author",
      title: "Инициатор",
      entries: (row) => [[row.author_id ?? null, row.author_name]],
    },
    {
      key: "assignees",
      title: CASE_NOTES_LABELS.assignees,
      entries: (row) =>
        row.recipients?.length
          ? row.recipients.map(({ id, name }) => [id, name])
          : [[null, ""]],
    },
  ].map((column) => {
    const labels = new Map(currentTabRows.flatMap(column.entries));
    const isEmployee = column.key !== "case";
    return {
      ...column,
      options: [...labels.keys()],
      optionLabel: (value) => labels.get(value) || String(value),
      searchLabel: isEmployee
        ? (value) =>
            labels.get(value)
              ? `${labels.get(value)} ${formatFullName(labels.get(value))}`
              : String(value)
        : undefined,
      renderOption: isEmployee
        ? (value) => (
            <ShortUserName
              name={labels.get(value)}
              userId={value}
              fallback={String(value)}
            />
          )
        : undefined,
    };
  });

  const matchesFilter = (filter, value) =>
    !filter || (filter.mode === "include") === filter.values.includes(value);
  const tabRows = Object.fromEntries(
    tabs.map(([key]) => [
      key,
      key === tab
        ? currentTabRows.filter(
            (row) =>
              (!numberFilter ||
                (row.task_number != null &&
                  matchesFilter(
                    numberFilter,
                    `№${formatTaskNumber(row.task_number, row.direction)}`,
                  ))) &&
              (row.kind === "reminder" ||
                matchesFilter(statusFilter, statusNames[row.status])) &&
              detailColumns.every(({ key, entries }) =>
                entries(row).some(([value]) =>
                  matchesFilter(detailFilters[key], value),
                ),
              ),
          )
        : matchingRows.filter((row) => inTab(row, key, userId)),
    ]),
  );
  const rows = tabRows[tab].toSorted(
    (a, b) => rowPriority(a) - rowPriority(b) || a.id - b.id,
  );

  return { statusOptions, numberOptions, detailColumns, tabRows, rows };
}

export default function TaskCenter({ userId, target }) {
  const { user } = useAuth();
  const [casePickerOpen, setCasePickerOpen] = useState(false);
  const [selectedTab, setTab] = useState(null);
  const [numberFilter, setNumberFilter] = useState(() =>
    target?.taskNumber
      ? { mode: "include", values: [`№${target.taskNumber}`] }
      : null,
  );
  const [detailFilters, setDetailFilters] = useState({});
  const focusRowRef = useRef(null);
  const [page, setPage] = useState(null);
  const [selectedRowId, setSelectedRowId] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState(null);
  const [period, setPeriod] = useState("");
  const today = useBusinessDate();
  const seenKey = `task-center-seen:${userId}`;
  const [seen, setSeen] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(seenKey));
      return saved?.day === today && Array.isArray(saved.ids)
        ? saved
        : { day: today, ids: [] };
    } catch {
      return { day: today, ids: [] };
    }
  });

  const markSeen = (requestId) => {
    const next = {
      day: today,
      ids: [...(seen.day === today ? seen.ids : []), requestId],
    };
    setSeen(next);
    try {
      localStorage.setItem(seenKey, JSON.stringify(next));
    } catch {
      // Подсветка всё равно снимется в открытом центре задач.
    }
  };
  const query = useQuery({
    queryKey: ["task-center", userId],
    enabled: userId != null,
    queryFn: async ({ signal }) =>
      (await api.get("/users/me/task-center", { signal })).data,
    refetchInterval: 15_000,
  });
  const targetRow = query.data?.items?.find(
    (row) => target?.requestId && row.request_id === target.requestId,
  );
  const tab =
    selectedTab ??
    (targetRow
      ? inTab(targetRow, target.tab, userId)
        ? target.tab
        : isClosedTaskStatus(targetRow.status)
          ? "completed"
          : targetRow.observing
            ? "copy"
            : "all"
      : (target?.tab ?? "all"));
  const taskRowsRef = useRef(null);
  useLayoutEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = taskRowsRef.current?.animate(
      [{ opacity: 0.35 }, { opacity: 1 }],
      { duration: 180, easing: "ease-out" },
    );
    return () => animation?.cancel();
  }, [tab, query.isPending]);

  const highlight = selectedTab === null && targetRow?.id;

  const { statusOptions, numberOptions, detailColumns, tabRows, rows } =
    getFilteredTaskRows({
      items: query.data?.items ?? [],
      period,
      today,
      tab,
      userId,
      numberFilter,
      statusFilter,
      detailFilters,
    });

  const clearFilter = (clear) => {
    clear();
    setPage(1);
    setSelectedRowId(null);
  };
  const clearAllFilters = () =>
    clearFilter(() => {
      setStatusFilter(null);
      setNumberFilter(null);
      setDetailFilters({});
      setPeriod("");
    });
  const activeFilters = [
    {
      key: "status",
      title: REPAIR_FIELDS_LABELS.status,
      filter: statusFilter,
      clear: () => setStatusFilter(null),
    },
    {
      key: "number",
      title: CASE_NOTES_LABELS.task,
      filter: numberFilter,
      clear: () => setNumberFilter(null),
    },
    ...detailColumns.map((column) => ({
      ...column,
      filter: detailFilters[column.key],
      displayValue: (value) =>
        value === null
          ? "(Пустые)"
          : column.key === "case"
            ? column.optionLabel(value)
            : formatFullName(column.optionLabel(value)),
      clear: () =>
        setDetailFilters((current) => ({ ...current, [column.key]: null })),
    })),
    {
      key: "period",
      title: "Дата создания",
      filter: period ? { values: [`До ${period} дней`] } : null,
      clear: () => setPeriod(""),
    },
  ].filter(({ filter }) => filter);

  const { createButtonAnchorRef, toolbarRef, statusColumnRef, taskColumnRef } =
    useTaskCenterLayout();

  const targetIndex = highlight
    ? rows.findIndex(({ id }) => id === highlight)
    : -1;
  const totalPages = Math.max(1, Math.ceil(rows.length / tasksPerPage));
  const currentPage = Math.min(
    page ?? Math.floor(Math.max(0, targetIndex) / tasksPerPage) + 1,
    totalPages,
  );
  const pageStart = (currentPage - 1) * tasksPerPage;
  const visibleRows = rows.slice(pageStart, pageStart + tasksPerPage);

  useEffect(() => {
    const row = focusRowRef.current;
    if (page !== null || !row) return;
    const toolbarHeight = toolbarRef.current.getBoundingClientRect().height;
    const headerHeight = row
      .closest("table")
      .tHead.getBoundingClientRect().height;
    row.style.scrollMarginTop = `${toolbarHeight + headerHeight}px`;
    row.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [highlight, currentPage, page, toolbarRef]);

  const changePage = (nextPage) => {
    setSelectedRowId(null);
    setPage(typeof nextPage === "function" ? nextPage(currentPage) : nextPage);
    toolbarRef.current.parentElement.scrollIntoView({
      block: "start",
      inline: "nearest",
    });
  };

  return (
    <div>
      <div className="mb-3 flex min-h-9.5 flex-wrap items-center justify-between gap-2 px-[calc(1.5rem+1px)]">
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <SectionHeaderIcon icon={ClipboardList} />
          Центр задач
        </h1>
        <div
          ref={createButtonAnchorRef}
          className="group/create-task ml-auto min-h-9"
        >
          <button
            type="button"
            disabled={!user || user.restricted_access}
            onClick={() => setCasePickerOpen(true)}
            className="relative z-35 inline-flex h-9 items-center gap-2 rounded-lg bg-[#245BC5] px-3 py-2 text-xs font-bold tracking-wider whitespace-nowrap text-white uppercase group-data-docked/create-task:fixed group-data-docked/create-task:right-(--create-task-right) group-data-docked/create-task:bottom-(--create-task-bottom) hover:bg-[#1D4CA8] disabled:opacity-50"
          >
            <Plus size={16} /> Создать задачу
          </button>
        </div>
      </div>
      <section>
        <div
          ref={toolbarRef}
          className="sticky top-0 z-30 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-slate-200 bg-white px-2 py-1 data-scrolled:bg-gray-50/65 data-scrolled:backdrop-blur-md motion-safe:transition-colors"
        >
          <UnderlinedTabs
            activeTab={tab}
            className="flex min-w-0 flex-wrap items-center gap-x-1"
          >
            {tabs.map(([key, title, Icon]) => {
              const additions = tabRows[key].filter((row) => {
                if (key !== "completed") return row.created_on === today;
                const finishedAt =
                  row.kind === "reminder"
                    ? row.reminder_read_at
                    : row.completed_at;
                return (
                  finishedAt && getBusinessDate(new Date(finishedAt)) === today
                );
              }).length;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={tab === key}
                  className={`inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-semibold hover:text-blue-700 ${tab === key ? "border-transparent text-blue-700" : "border-transparent text-slate-700"}`}
                  onClick={() => {
                    if (key !== tab) {
                      setNumberFilter(null);
                      setStatusFilter(null);
                      setDetailFilters({});
                    }
                    setTab(key);
                    setPage(1);
                    setSelectedRowId(null);
                  }}
                >
                  <Icon size={16} aria-hidden="true" />
                  {title}
                  <span className="inline-flex items-center gap-1">
                    <CountBadge count={tabRows[key].length} neutral />
                    {additions > 0 && (
                      <span className="rounded-full bg-green-200 px-1.5 text-xs text-green-900 tabular-nums">
                        +{additions}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </UnderlinedTabs>
          <SearchableSelect
            ariaLabel="Дата создания задачи"
            className="mr-4 ml-auto w-40 shrink-0"
            value={period}
            onChange={(value) => {
              setPeriod(value);
              setPage(1);
              setSelectedRowId(null);
            }}
            options={[
              { id: "", name: "За всё время" },
              ...periods.map((days) => ({
                id: String(days),
                name: `До ${days} дней`,
              })),
            ]}
            searchable={false}
            allowClear={false}
          />
        </div>
        {activeFilters.length > 0 && (
          <div className="mx-2 flex flex-wrap items-center gap-1.5 border-x border-slate-200 bg-slate-50 px-3 py-1.5 text-[13px] sm:mx-4">
            <span className="text-slate-700">Фильтры:</span>
            {activeFilters.map(
              ({ key, title, filter, displayValue, clear }) => {
                const values = filter.values
                  .map((value) => (displayValue ? displayValue(value) : value))
                  .join(", ");
                const label = `${title}: ${filter.mode === "exclude" ? "кроме " : ""}${values}`;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => clearFilter(clear)}
                    title={label}
                    aria-label={`Снять фильтр. ${label}`}
                    className="inline-flex max-w-full items-center gap-1 rounded-md bg-blue-50 px-2.25 py-1 text-[13px] leading-tight text-blue-700 hover:bg-blue-100"
                  >
                    <span className="max-w-72 truncate">{label}</span>
                    <X className="size-3 shrink-0" aria-hidden="true" />
                  </button>
                );
              },
            )}
            <button
              type="button"
              onClick={clearAllFilters}
              className="ml-auto inline-flex items-center gap-2 pl-3 font-medium text-blue-700 underline underline-offset-2 hover:text-blue-900"
            >
              <RotateCw size={16} aria-hidden="true" />
              {ACTION_LABELS.resetFilters}
            </button>
          </div>
        )}
        <div className="mx-2 min-w-272 rounded-b-lg border border-t-0 border-slate-200 bg-white sm:mx-4">
          <table
            id="task-center-table"
            className="w-full min-w-272 border-separate border-spacing-x-0 border-spacing-y-0 text-left text-sm"
          >
            <thead className="sticky top-(--task-toolbar-height,0px) z-20 bg-slate-200 text-slate-600 shadow-sm">
              <tr>
                <th
                  ref={statusColumnRef}
                  className="w-px py-1.5 pr-3 pl-2 whitespace-nowrap [&>button]:w-fit [&>button]:pr-1 [&>button]:pl-2.25 [&>button]:text-left"
                >
                  {!statusOptions.length && !statusFilter ? (
                    <span className="pl-2.25">
                      {REPAIR_FIELDS_LABELS.status}
                    </span>
                  ) : (
                    <LocalColumnFilter
                      optionClassName="font-bold text-slate-900"
                      column={statusColumn}
                      filters={{ status: statusFilter }}
                      options={statusOptions}
                      onChange={(value) => {
                        setStatusFilter(value);
                        setPage(1);
                        setSelectedRowId(null);
                      }}
                    >
                      <span className="inline-flex items-center gap-1 pl-2.25">
                        Статус{" "}
                        <Filter
                          size={14}
                          className="size-3 fill-current"
                          aria-hidden="true"
                        />
                      </span>
                    </LocalColumnFilter>
                  )}
                </th>
                <th
                  ref={taskColumnRef}
                  className="w-[35%] px-3 py-1.5 [&>button]:w-fit [&>button]:px-0 [&>button]:text-left"
                >
                  {numberOptions.length || numberFilter ? (
                    <LocalColumnFilter
                      optionClassName="font-bold text-slate-900"
                      column={taskColumn}
                      filters={{ number: numberFilter }}
                      options={numberOptions}
                      onChange={(value) => {
                        setNumberFilter(value);
                        setPage(1);
                        setSelectedRowId(null);
                      }}
                    >
                      <span className="inline-flex items-center gap-1">
                        Задача{" "}
                        <Filter
                          size={14}
                          className="size-3 fill-current"
                          aria-hidden="true"
                        />
                      </span>
                    </LocalColumnFilter>
                  ) : (
                    CASE_NOTES_LABELS.task
                  )}
                </th>
                {detailColumns.map((column) => (
                  <th
                    key={column.key}
                    className={`py-1.5 pr-2 whitespace-nowrap [&>button]:w-fit [&>button]:px-0 [&>button]:text-left ${column.key === "case" ? "pl-2" : "pl-4.25"}`}
                  >
                    {column.options.length || detailFilters[column.key] ? (
                      <LocalColumnFilter
                        optionClassName="font-bold text-slate-900"
                        column={column}
                        filters={detailFilters}
                        options={column.options}
                        onChange={(value) => {
                          setDetailFilters((current) => ({
                            ...current,
                            [column.key]: value,
                          }));
                          setPage(1);
                          setSelectedRowId(null);
                        }}
                      >
                        <span className="inline-flex items-center gap-1">
                          {column.title}
                          <Filter
                            size={14}
                            className="size-3 fill-current"
                            aria-hidden="true"
                          />
                        </span>
                      </LocalColumnFilter>
                    ) : (
                      column.title
                    )}
                  </th>
                ))}
                <th className="px-2 py-1.5 whitespace-nowrap">Создана</th>
                <th className="px-2 py-1.5 whitespace-nowrap">Срок</th>
                <th className="px-2 py-1.5 whitespace-nowrap">Исполнено</th>
              </tr>
            </thead>
            <tbody ref={taskRowsRef}>
              {visibleRows.map((row) => (
                <TaskCenterRow
                  key={row.id}
                  row={row}
                  userId={userId}
                  today={today}
                  seen={seen}
                  markSeen={markSeen}
                  tab={tab}
                  selectedRowId={selectedRowId}
                  setSelectedRowId={setSelectedRowId}
                  historyOpen={historyOpen}
                  setHistoryOpen={setHistoryOpen}
                  highlight={highlight}
                  focusRowRef={focusRowRef}
                />
              ))}
              {!rows.length && (
                <tr>
                  <td
                    colSpan={8}
                    className="px-3 py-5 text-center text-slate-600"
                  >
                    {query.isPending
                      ? FEEDBACK_LABELS.loading
                      : query.isError
                        ? "Не удалось загрузить задачи"
                        : "Нет записей"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {totalPages > 1 && (
          <nav aria-label="Страницы задач" className="mt-2 flex justify-center">
            <CasePagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={changePage}
            />
          </nav>
        )}
      </section>
      {casePickerOpen && user && (
        <TaskCasePicker user={user} onClose={() => setCasePickerOpen(false)} />
      )}
    </div>
  );
}
