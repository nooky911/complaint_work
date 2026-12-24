import { createContext, useContext, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import api from "../../api/api";
import { EMPTY_FILTER_VALUE } from "../../constants/filters";
import { FORM_HINT_LABELS, SEARCH_LABELS } from "../../constants/labels";
import { useAuth } from "../../context/AuthContext";
import { useDebouncedValue } from "../../hooks/useDebounce";
import { formatDate } from "../../utils/formatters";
import { MultiSelectField } from "../inputs/index.jsx";

const FilterSearchContext = createContext(null);

export function FilterSearchProvider({
  children,
  filters,
  selectedLabels,
  updateFilter,
  direction,
  restricted,
  isOpen,
}) {
  const { user } = useAuth();
  const scope = `${user?.id}:${direction}:${restricted}`;
  const teamId =
    direction === "loco" && (filters.my_team_only || filters.my_responsibility)
      ? (user?.edit_team_id ?? null)
      : null;
  const [picked, setPicked] = useState({});
  function remember(field, options) {
    if (!field.endsWith("_id") || !options.length) return;
    setPicked((previous) => {
      const currentScope = previous[scope] ?? {};
      const byId = new Map(
        [...(currentScope[field] ?? []), ...options].map((option) => [
          String(option.value),
          option,
        ]),
      );
      return {
        ...previous,
        [scope]: { ...currentScope, [field]: Array.from(byId.values()) },
      };
    });
  }
  return (
    <FilterSearchContext.Provider
      value={{
        filters,
        selectedLabels,
        updateFilter,
        direction,
        restricted,
        isOpen,
        userId: user?.id,
        teamId,
        picked: picked[scope],
        remember,
      }}
    >
      {children}
    </FilterSearchContext.Provider>
  );
}

/** Обычный список в ограниченном просмотре, поиск с сервера в остальных разделах. */
export function FilterSearchField({ field, options: eagerOptions, ...props }) {
  const {
    filters,
    selectedLabels,
    updateFilter,
    direction,
    restricted,
    isOpen,
    userId,
    teamId,
    picked,
    remember,
  } = useContext(FilterSearchContext);
  const selectedValues = filters[field] ?? [];
  const isDate = field.endsWith("_date");
  const jsonFilters = useMemo(() => {
    // Подсказки не зависят от выбора в самом раскрытом списке.
    const scope = { ...filters };
    delete scope[field];
    if (Array.isArray(scope.empty_fields)) {
      scope.empty_fields = scope.empty_fields.filter((name) => name !== field);
      if (!scope.empty_fields.length) delete scope.empty_fields;
    }
    return JSON.stringify(scope);
  }, [filters, field]);
  const [search, setSearch] = useState("");
  const term = search.trim();
  const key = Array.from(term).length >= 2 ? `${term}\n${jsonFilters}` : null;
  const debouncedKey = useDebouncedValue(key, 300);
  const active =
    !restricted &&
    isOpen &&
    userId != null &&
    key !== null &&
    key === debouncedKey;
  const query = useQuery({
    queryKey: [
      "filter-suggestions",
      userId,
      direction,
      field,
      teamId,
      active ? key : null,
    ],
    queryFn: async ({ signal }) =>
      (
        await api.get(
          direction === "train"
            ? "/train/filter-suggestions"
            : "/references/filter-suggestions",
          { params: { field, q: term, filters: jsonFilters }, signal },
        )
      ).data,
    enabled: active,
    gcTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  if (restricted) {
    return (
      <MultiSelectField
        {...props}
        selectedValues={selectedValues}
        options={
          isDate
            ? (Array.isArray(eagerOptions) ? eagerOptions : []).map(
                (value) => ({ id: value, name: formatDate(value) }),
              )
            : eagerOptions
        }
        onChange={(values) => updateFilter(field, values)}
      />
    );
  }

  const options =
    active && !query.isFetching && !query.isError
      ? (query.data ?? []).slice(0, 20)
      : [];
  const selectedOptions = isDate
    ? selectedValues
        .filter((value) => value !== EMPTY_FILTER_VALUE)
        .map((value) => ({ value, label: formatDate(value) }))
    : [...(picked?.[field] ?? []), ...(selectedLabels?.[field] ?? [])];
  const retry =
    active && query.isError && !query.isFetching ? query.refetch : undefined;
  const message =
    key === null
      ? FORM_HINT_LABELS.minTwoCharacters
      : retry
        ? "Не удалось выполнить поиск."
        : !active || query.isFetching || query.isPending
          ? "Поиск…"
          : !options.length
            ? SEARCH_LABELS.empty
            : null;

  return (
    <MultiSelectField
      {...props}
      selectedValues={selectedValues}
      selectedOptions={selectedOptions}
      options={options}
      remoteSearch={{ value: search, onChange: setSearch, message, retry }}
      onChange={(values) => {
        remember(
          field,
          options.filter(({ value }) =>
            values.some((selected) => String(selected) === String(value)),
          ),
        );
        updateFilter(field, values);
      }}
    />
  );
}
