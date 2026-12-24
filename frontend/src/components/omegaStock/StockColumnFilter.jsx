import { useMemo, useState } from "react";
import { ColumnFilter } from "../common/ColumnFilter";
import { useOmegaStockFilterOptions } from "../../hooks/api/useOmegaStockApi";
import { useDebouncedValue } from "../../hooks/useDebounce";
import { formatOmegaStockValue } from "../../utils/omegaStockFormatters";
import { sortRegionalCenterOptions } from "../../utils/formatters";

const formatFilterOption = (value, format) =>
  format === "files"
    ? value === "1" ? "Есть" : "Нет"
    : formatOmegaStockValue(value, format);

export function StockColumnFilter({
  kind,
  column,
  filters,
  onChange,
  children,
  caseSelection = false,
  direction = "loco",
  contentFilters,
  contentValues,
  optionClassName = "",
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const remote = contentValues !== undefined;
  const term = search.trim().slice(0, 100);
  const prefix = useDebouncedValue(term, 300);
  const waitingForSearch = remote && term !== prefix;
  const otherFilters = useMemo(() => {
    if (remote) return filters;
    const next = { ...filters };
    delete next[column.key];
    return next;
  }, [filters, column.key, remote]);
  const {
    data: rawOptions = [],
    isFetching,
    isLoading: queryLoading,
    isError: queryError,
    refetch,
  } = useOmegaStockFilterOptions(
    kind,
    column.key,
    otherFilters,
    open && (!remote || (!waitingForSearch && prefix.length >= 2)),
    caseSelection,
    direction,
    contentFilters,
    remote,
    remote ? prefix : "",
  );
  const isLoading = remote
    ? term.length >= 2 && (waitingForSearch || isFetching)
    : queryLoading;
  const isError =
    queryError && (!remote || (!waitingForSearch && prefix.length >= 2));
  const options = useMemo(
    () =>
      column.key === "warehouse" ||
      column.key === "regional_center" ||
      (kind === "inplant" && column.key === "recipient")
        ? sortRegionalCenterOptions(rawOptions)
        : rawOptions,
    [rawOptions, kind, column.key],
  );

  return (
    <ColumnFilter
      column={column}
      filters={filters}
      onChange={onChange}
      contentValues={contentValues}
      options={options}
      optionClassName={optionClassName}
      open={open}
      setOpen={setOpen}
      search={search}
      setSearch={setSearch}
      waitingForSearch={waitingForSearch}
      isLoading={isLoading}
      isError={isError}
      refetch={refetch}
      formatOption={formatFilterOption}
    >
      {children}
    </ColumnFilter>
  );
}
