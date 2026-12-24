import { message } from "antd";
import { Link } from "react-router-dom";
import { getCaseListLink } from "../../utils/userSections";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Layers, Plus, SquarePlus, RotateCw, Search, X } from "lucide-react";
import api from "../../api/api";
import {
  FEEDBACK_LABELS,
  SEARCH_LABELS,
  ACTION_LABELS,
  CASE_VIEW_LABELS,
  PROFILE_FIELDS_LABELS,
  REPAIR_FIELDS_LABELS,
  SHARED_LABELS,
} from "../../constants/labels";
import { CaseSelectionTable } from "../common/CaseSelectionTable";
import { CasePagination } from "../shared/CasePagination";
import { MultiSelectField } from "../inputs/index.jsx";
import { SearchableSelect } from "../inputs/index.jsx";
import ShortUserName from "../common/ShortUserName";
import { caseOwnerPhotoUrl } from "../../hooks/api/useProfilePhoto";
import { useToast } from "../../hooks/useToast";
import { useDebouncedValue } from "../../hooks/useDebounce";
import { formatApiError, formatFullName } from "../../utils/formatters";
import { getStatusConfig } from "../../utils/statusHelpers";

import { refreshTaskQueries } from "../../hooks/api/useTasksApi";
import { useCaseNotesEdit } from "../../hooks/useCaseNotesEdit";
import { NewTaskForm } from "../tasks/NewTaskForm";

function SelectedCasesTaskForm({ user, ownerIds, options, caseCount, onBack, save }) {
  const initialRecipients = ownerIds.filter((id) =>
    options.recipients.some((recipient) => recipient.id === id),
  );
  const { fields } = useCaseNotesEdit(null, () => {}, { initialRecipients });
  return (
    <>
      {initialRecipients.length !== ownerIds.length && (
        <p className="text-sm text-slate-600">
          Часть ответственных недоступна для назначения на выбранные случаи. Проверьте поле «Кому?».
        </p>
      )}
      <NewTaskForm
        kind="task"
        user={user}
        editor={fields}
        recipientQuery={{
          data: options.recipients,
          observerOptions: options.observers,
          editingGroup: options.editing_group,
        }}
        disabled={save.isPending}
        caseCount={caseCount}
        onBack={onBack}
        onSubmit={save.mutate}
      />
    </>
  );
}

function SelectedCasesTaskDialog({ user, direction, caseIds, ownerIds, onBack, onCreated }) {
  const dialogRef = useRef(null);
  const client = useQueryClient();
  const selection = { direction, case_ids: caseIds };
  const options = useQuery({
    queryKey: ["multi-case-task-options", user.id, selection],
    queryFn: async ({ signal }) =>
      (await api.post("/users/me/multi-case-task/options", selection, { signal })).data,
  });
  const save = useMutation({
    mutationFn: (task) => api.post("/users/me/multi-case-task", { ...selection, task }),
    onSuccess: () => {
      void refreshTaskQueries(client);
      onCreated();
      message.success("Успешно создано");
    },
  });
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={dialogRef}
      data-case-window
      aria-labelledby="selected-cases-task-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!save.isPending) onBack();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-3xl overflow-auto rounded-2xl bg-white text-slate-900 shadow-2xl backdrop:bg-slate-900/35"
    >
      <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
        <h2 id="selected-cases-task-title" className="flex items-center gap-3 text-lg font-bold">
          <SquarePlus className="size-6 text-blue-800" aria-hidden="true" />
          Новая задача
        </h2>
        <button type="button" aria-label={ACTION_LABELS.close} onClick={onBack} disabled={save.isPending}
          className="rounded-lg p-2 hover:bg-slate-100 disabled:opacity-50">
          <X className="size-5" aria-hidden="true" />
        </button>
      </header>
      <div className="space-y-4 p-5">
        <p className="flex items-center gap-3 rounded-lg bg-blue-50 px-4 py-3 text-sm font-medium">
          <Layers className="size-5 text-blue-700" aria-hidden="true" />
          <span>
            Выбрано случаев: <strong>{caseIds.length}</strong>
            {options.data?.case_number != null && <> <strong>(№{options.data.case_number})</strong></>}
          </span>
        </p>
        {options.data ? (
          <SelectedCasesTaskForm
            {...{ user, ownerIds, onBack, save }}
            caseCount={caseIds.length}
            options={options.data}
          />
        ) : options.isError ? (
          <p role="alert" className="text-sm text-red-700">
            {formatApiError(options.error, "Не удалось загрузить сотрудников")}{" "}
            <button type="button" className="underline" onClick={() => options.refetch()}>
              {ACTION_LABELS.retry}
            </button>
          </p>
        ) : (
          <p role="status" className="text-sm text-slate-600">{FEEDBACK_LABELS.loading}</p>
        )}
        {save.isError && (
          <p role="alert" className="text-sm text-red-700">
            {formatApiError(save.error, "Не удалось создать задачу")}
          </p>
        )}
      </div>
    </dialog>
  );
}

const pageSize = 25;
const directions = [
  { id: "loco", name: "Локомотивы" },
  { id: "train", name: "Электропоезда" },
];
const columns = [
  { key: "display_number", title: CASE_VIEW_LABELS.case },
  { key: "locomotive", title: CASE_VIEW_LABELS.locomotive },
  { key: "equipment", title: SHARED_LABELS.equipment },
  { key: "serial", title: CASE_VIEW_LABELS.serialNumberWithDate },
  { key: "supplier", title: REPAIR_FIELDS_LABELS.supplier },
  { key: "status", title: REPAIR_FIELDS_LABELS.status },
  { key: "responsible", title: CASE_VIEW_LABELS.responsible },
];

const searchKeys = ["display_number", "locomotive", "equipment", "serial"];
const choiceKeys = ["supplier", "status"];
const ownerGroup = (option) => option.group_key ?? "unaffiliated";

function TaskCaseChoiceFilter({ column, request, userId, onChange, disabled }) {
  const [opened, setOpened] = useState(false);
  const { [column.key]: selectedFilter, ...otherFilters } = request.filters;
  const optionsRequest = { ...request, filters: otherFilters };
  const values = useQuery({
    queryKey: ["task-case-picker-options", userId, column.key, optionsRequest],
    enabled: opened && !disabled,
    queryFn: async ({ signal }) =>
      (
        await api.post("/users/me/task-case-picker", optionsRequest, {
          signal,
          params: { column: column.key },
        })
      ).data,
  });
  const makeOption = (value) => ({
    id: value,
    name: column.key === "responsible" ? formatFullName(value) : value,
  });
  const selected = selectedFilter?.values ?? [];
  const options = (values.data ?? []).filter(Boolean).map(makeOption);
  return (
    <div className="min-w-0">
      <MultiSelectField
        showSelectedCount
        fitOptionsWidth
        label={column.title}
        labelClassName="mb-1 block pl-2.5 text-sm font-medium text-slate-700"
        disabled={disabled}
        selectedValues={selected}
        selectedOptions={selected.map(makeOption)}
        options={options}
        placeholder={
          values.isFetching ? FEEDBACK_LABELS.loading : SEARCH_LABELS.all
        }
        allowClear={selected.length > 0}
        onOpen={() => setOpened(true)}
        onChange={onChange}
      />
      {values.isError && (
        <button
          type="button"
          className="text-xs text-red-700 underline"
          onClick={() => values.refetch()}
        >
          Повторить загрузку
        </button>
      )}
    </div>
  );
}

export function TaskCasePicker({ user, onClose }) {
  const closeRef = useRef(null);
  const { showError } = useToast();
  const canChooseDirection =
    user.role === "superadmin" || user.direction === "both";
  const [direction, setDirection] = useState(
    canChooseDirection ? "" : user.direction === "train" ? "train" : "loco",
  );
  const [ownerIds, setOwnerIds] = useState([]);
  const ownersQuery = useQuery({
    queryKey: ["task-case-picker-owners", user.id, direction],
    enabled: Boolean(direction),
    queryFn: async ({ signal }) =>
      (
        await api.get("/users/me/task-case-picker/owners", {
          signal,
          params: { direction },
        })
      ).data,
  });
  const ready = Boolean(direction && ownerIds.length);
  const [filters, setFilters] = useState({});
  const [search, setSearch] = useState({});
  const debouncedSearch = useDebouncedValue(search, 300);
  const [overdue, setOverdue] = useState(false);
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [taskCaseIds, setTaskCaseIds] = useState(null);
  const toggleCase = (id) => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const visibleColumns = columns.map((column) =>
    column.key === "locomotive" && direction === "train"
      ? { ...column, title: CASE_VIEW_LABELS.electricTrain }
      : column,
  );
  const request = {
    direction,
    owner_ids: ownerIds,
    filters,
    search: debouncedSearch,
    overdue,
  };
  const requestKey = JSON.stringify(request);
  const query = useQuery({
    queryKey: ["task-case-picker", user.id, requestKey, page],
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === requestKey ? previous : undefined,
    enabled: ready && search === debouncedSearch,
    queryFn: async ({ signal }) =>
      (
        await api.post("/users/me/task-case-picker", request, {
          signal,
          params: { offset: (page - 1) * pageSize, limit: pageSize },
        })
      ).data,
  });

  const queryClient = useQueryClient();
  const total = query.data?.total ?? 0;
  const idsKey = ["task-case-picker-ids", user.id, requestKey];
  const fetchMatchingIds = async (signal) => {
    const { data } = await api.post("/users/me/task-case-picker", request, {
      signal,
      params: { ids_only: true },
    });
    return data.ids;
  };
  const matchingIds = useQuery({
    queryKey: idsKey,
    queryFn: ({ signal }) => fetchMatchingIds(signal),
    enabled:
      ready &&
      search === debouncedSearch &&
      total > pageSize &&
      selectedIds.size >= total,
    staleTime: 30_000,
  });
  const resultIds =
    total <= pageSize
      ? query.data?.items.map(({ id }) => id)
      : matchingIds.data;
  const allSelected =
    search === debouncedSearch &&
    total > 0 &&
    resultIds?.length === total &&
    resultIds.every((id) => selectedIds.has(id));

  const selectAllRequest = useRef(null);
  useLayoutEffect(
    () => () => selectAllRequest.current?.abort(),
    [requestKey, search],
  );
  const selectAll = useMutation({
    mutationFn: async () => {
      const controller = new AbortController();
      selectAllRequest.current = controller;
      const ids = await fetchMatchingIds(controller.signal);
      if (!controller.signal.aborted) {
        queryClient.setQueryData(idsKey, ids);
        setSelectedIds(new Set(ids));
      }
    },
  });

  useEffect(() => {
    const trigger = document.activeElement;
    closeRef.current?.focus();
    return () => trigger?.focus();
  }, []);

  const resetFilters = () => {
    setOwnerIds([]);
    setSelectedIds(new Set());
    setFilters({});
    setSearch({});
    setOverdue(false);
    setPage(1);
  };
  return createPortal(
    <>
    <div className="fixed inset-0 z-80 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-case-picker-title"
        className="flex max-h-[94vh] w-full max-w-375 flex-col rounded-2xl bg-white shadow-2xl"
        onKeyDown={(event) => {
          if (
            !event.currentTarget.contains(event.target) ||
            event.defaultPrevented
          )
            return;
          if (event.key === "Escape") onClose();
          if (event.key !== "Tab") return;
          const controls = [
            ...event.currentTarget.querySelectorAll(
              "button:not(:disabled), input:not(:disabled)",
            ),
          ];
          const target =
            event.shiftKey && event.target === controls[0]
              ? controls.at(-1)
              : !event.shiftKey && event.target === controls.at(-1)
                ? controls[0]
                : null;
          if (target) {
            event.preventDefault();
            target.focus();
          }
        }}
      >
        <header className="flex items-center justify-between gap-3 rounded-t-2xl border-b border-slate-200 bg-slate-50 px-5 py-4">
          <h2
            id="task-case-picker-title"
            className="flex items-center gap-2 text-lg font-bold text-slate-900"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-700">
              <Layers className="size-5" aria-hidden="true" />
            </span>
            Выбор случая
          </h2>
          <button
            ref={closeRef}
            type="button"
            aria-label={ACTION_LABELS.close}
            onClick={onClose}
            className="rounded-lg p-2 hover:bg-slate-200"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </header>
        <div className="relative z-20 border-b border-slate-200 bg-slate-50 px-5 py-3">
          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-8">
            <SearchableSelect
              fitOptionsWidth
              label={PROFILE_FIELDS_LABELS.direction}
              labelClassName="pl-2.5 text-sm font-medium text-slate-700"
              value={direction}
              placeholder="Выберите…"
              options={directions}
              searchable={false}
              allowClear={false}
              isDisabled={!canChooseDirection}
              onChange={(value) => {
                if (value === direction) return;
                setDirection(value);
                resetFilters();
              }}
            />
            <div className="min-w-0">
              <MultiSelectField
                showSelectedCount
                fitOptionsWidth
                label={CASE_VIEW_LABELS.responsible}
                labelClassName="mb-1 block pl-2.5 text-sm font-medium text-slate-700"
                employeeOptions
                getOptionGroup={ownerGroup}
                options={ownersQuery.data ?? []}
                selectedValues={ownerIds}
                disabled={
                  !direction || ownersQuery.isPending || ownersQuery.isError
                }
                placeholder={
                  direction && ownersQuery.isPending
                    ? FEEDBACK_LABELS.loading
                    : "Выберите…"
                }
                allowClear={ownerIds.length > 0}
                onChange={(ids) => {
                  const selected = (ownersQuery.data ?? []).filter(({ id }) =>
                    ids.includes(id),
                  );
                  const group = selected[0]?.group_key;
                  if (
                    ids.length > 1 &&
                    (!group ||
                      selected.some(
                        (person) =>
                          person.group_key !== group ||
                          (direction === "train" &&
                            ids.some(
                              (id) =>
                                id !== person.id &&
                                !person.partner_ids.includes(id),
                            )),
                      ))
                  ) {
                    showError(
                      CASE_VIEW_LABELS.responsible,
                      "Вместе можно выбрать только участников одной группы редактирования.",
                    );
                    return;
                  }
                  setOwnerIds(ids);
                  setSelectedIds(new Set());
                  setPage(1);
                }}
              />
              {ownersQuery.isError && (
                <button
                  type="button"
                  className="text-xs text-red-700 underline"
                  onClick={() => ownersQuery.refetch()}
                >
                  Повторить загрузку
                </button>
              )}
            </div>
            {visibleColumns
              .filter(({ key }) => searchKeys.includes(key))
              .map(({ key, title }) => (
                <label
                  key={key}
                  className="flex min-w-0 flex-col gap-1 text-sm font-medium text-slate-700"
                >
                  <span className="pl-2.5">
                    {key === "serial"
                      ? CASE_VIEW_LABELS.serialNumberShort
                      : key === "display_number"
                        ? CASE_VIEW_LABELS.caseNumber
                        : title}
                  </span>
                  <span className="relative">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      value={search[key] || ""}
                      disabled={!ready}
                      placeholder="Поиск…"
                      maxLength={100}
                      className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-2 pl-8 text-slate-900 shadow-sm focus:border-indigo-500 focus:outline-none"
                      onChange={(event) => {
                        const value = event.target.value;
                        setSearch((current) => ({ ...current, [key]: value }));
                        setPage(1);
                      }}
                    />
                  </span>
                </label>
              ))}
            {visibleColumns
              .filter(({ key }) => choiceKeys.includes(key))
              .map((column) => (
                <TaskCaseChoiceFilter
                  key={column.key}
                  {...{ column, request }}
                  userId={user.id}
                  disabled={!ready}
                  onChange={(values) => {
                    setFilters((current) => {
                      const next = { ...current };
                      if (values.length)
                        next[column.key] = { mode: "include", values };
                      else delete next[column.key];
                      return next;
                    });
                    setPage(1);
                  }}
                />
              ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <div className="mr-auto flex flex-wrap items-center gap-2 text-sm text-slate-900">
              <span>Всего случаев: {query.data?.total ?? "—"}</span>
              <span aria-live="polite">
                {selectedIds.size > 0 && (
                  <span className="inline-block rounded-full bg-blue-100 px-3 py-1 font-semibold text-blue-700">
                    Выбрано: {selectedIds.size}
                  </span>
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTaskCaseIds([...selectedIds].sort((a, b) => a - b))}
              disabled={selectedIds.size === 0 || selectAll.isPending}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium ${
                selectedIds.size === 0
                  ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400"
                  : "border-transparent bg-[#245BC5] text-white hover:bg-[#1D4CA8]"
              }`}
            >
              <Plus size={16} aria-hidden="true" />
              {ACTION_LABELS.create}
            </button>
            <label className="inline-flex cursor-pointer items-center gap-2 px-2 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={overdue}
                disabled={!ready}
                className="size-4 cursor-pointer accent-blue-600"
                onChange={(event) => {
                  setOverdue(event.target.checked);
                  setPage(1);
                }}
              />
              {CASE_VIEW_LABELS.overdueOnly}
            </label>
            <button
              type="button"
              onClick={() => {
                if (canChooseDirection) setDirection("");
                resetFilters();
              }}
              className="inline-flex items-center gap-2 border-l border-slate-300 pl-3 text-sm font-medium text-blue-700 underline underline-offset-2 hover:text-blue-900"
            >
              <RotateCw size={16} aria-hidden="true" />
              {ACTION_LABELS.resetFilters}
            </button>
          </div>
          {selectAll.isError && selectAll.error?.code !== "ERR_CANCELED" && (
            <p role="alert" className="mt-2 text-right text-sm text-red-700">
              Не удалось выбрать все случаи. Попробуйте ещё раз.
            </p>
          )}
        </div>
        <div className="min-h-0 overflow-y-auto">
          {!ready ? (
            <p
              role="status"
              className="px-5 py-10 text-center text-sm text-slate-600"
            >
              {direction
                ? "Выберите ответственного, чтобы увидеть случаи."
                : "Выберите направление и ответственного, чтобы увидеть случаи."}
            </p>
          ) : (
            <CaseSelectionTable
              data={query.data}
              isPending={
                search !== debouncedSearch ||
                query.isPending ||
                query.isPlaceholderData
              }
              isError={query.isError}
              refetch={query.refetch}
              columns={visibleColumns}
              {...{ page, setPage, pageSize }}
              isSelected={(id) => selectedIds.has(id)}
              selectionFirst
              cellPaddingClassName="px-2"
              selectionHeader={
                <input
                  type="checkbox"
                  checked={allSelected}
                  aria-label="Выбрать все случаи по текущим фильтрам"
                  title="Выбрать все случаи по текущим фильтрам"
                  aria-busy={selectAll.isPending}
                  disabled={
                    selectAll.isPending ||
                    search !== debouncedSearch ||
                    !query.data?.total ||
                    query.isError
                  }
                  onChange={() => {
                    if (allSelected) {
                      const matched = new Set(resultIds);
                      setSelectedIds(
                        (previous) =>
                          new Set(
                            [...previous].filter((id) => !matched.has(id)),
                          ),
                      );
                    } else {
                      selectAll.mutate();
                    }
                  }}
                  className="size-4 cursor-pointer rounded accent-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
                />
              }
              showPagination={false}
              onSelectRow={(item) => toggleCase(item.id)}
              renderValue={(item, column) => {
                if (
                  column.key === "display_number" &&
                  item.display_number != null
                ) {
                  return (
                    <Link
                      {...getCaseListLink({
                        direction,
                        caseId: item.id,
                        number: item.display_number,
                        newTab: true,
                      })}
                      className="inline-block font-semibold text-slate-900 underline-offset-2 hover:text-blue-700 hover:underline focus-visible:text-blue-700 focus-visible:underline"
                    >
                      №{item.display_number}
                    </Link>
                  );
                }
                if (column.key === "status" && item.status) {
                  const { style } = getStatusConfig(
                    item,
                    undefined,
                    user.case_status_rules,
                  );
                  return (
                    <span
                      className={`inline-block rounded-lg px-3 py-1 ${style}`}
                    >
                      {item.status}
                    </span>
                  );
                }
                if (column.key === "responsible" && item.responsible) {
                  return (
                    <ShortUserName
                      name={item.responsible}
                      userId={item.responsible_id}
                      photoUrl={caseOwnerPhotoUrl(item.id, item.responsible_id)}
                      className="rounded-full border border-slate-200 bg-white px-2 py-0.5 whitespace-nowrap"
                    />
                  );
                }
                return item[column.key];
              }}
              renderSelection={(item) => (
                <input
                  type="checkbox"
                  checked={selectedIds.has(item.id)}
                  aria-label={`Выбрать случай №${item.display_number}`}
                  onChange={() => toggleCase(item.id)}
                  className="size-4 cursor-pointer rounded accent-blue-600"
                />
              )}
            />
          )}
        </div>
        <footer className="grid items-center gap-2 border-t border-slate-200 px-5 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          {query.data?.total > pageSize && (
            <nav
              aria-label="Страницы случаев"
              className="justify-self-center sm:col-start-2"
            >
              <CasePagination
                currentPage={page}
                totalPages={Math.ceil(query.data.total / pageSize)}
                onPageChange={setPage}
              />
            </nav>
          )}
          <button
            type="button"
            onClick={onClose}
            className="justify-self-end rounded-lg border border-slate-300 px-3 py-2 hover:bg-slate-50 sm:col-start-3 sm:row-start-1"
          >
            {ACTION_LABELS.close}
          </button>
        </footer>
      </section>
    </div>
    {taskCaseIds && (
      <SelectedCasesTaskDialog
        {...{ user, direction, ownerIds }}
        caseIds={taskCaseIds}
        onBack={() => setTaskCaseIds(null)}
        onCreated={onClose}
      />
    )}
    </>,
    document.body,
  );
}
