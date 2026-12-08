import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../context/AuthContext";

import {
  getOmegaStockDocuments,
  getOmegaStockFilterOptions,
  getOmegaStockFiles,
  getOmegaStockItems,
  getStockLinkCaseFilterOptions,
} from "../../api/omegaStock";

export const useOmegaStockDocuments = (kind, page, pageSize, filters, sort, contentFilters) =>
  useQuery({
    queryKey: ["omega-stock", "documents", kind, page, pageSize, filters, sort, contentFilters],
    queryFn: () =>
      getOmegaStockDocuments(
        kind,
        (page - 1) * pageSize,
        pageSize + 1,
        filters,
        sort,
        contentFilters,
      ),
    enabled: Boolean(kind),
  });

export const useOmegaStockFilterOptions = (
  kind,
  column,
  filters,
  enabled,
  caseSelection = false,
  direction = "loco",
  contentFilters,
  contentColumn = false,
  search = "",
) => {
  const { user } = useAuth();
  return useQuery({
    queryKey: [
      "omega-stock",
      "filter-options",
      kind,
      column,
      filters,
      caseSelection,
      contentFilters,
      contentColumn,
      search,
      caseSelection ? user?.id : null,
      caseSelection ? direction : null,
    ],
    queryFn: () =>
      caseSelection
        ? getStockLinkCaseFilterOptions(column, filters, direction)
        : getOmegaStockFilterOptions(kind, column, filters, contentFilters, contentColumn, search),
    enabled: Boolean(kind && column && enabled),
    staleTime: 0,
    ...(contentColumn && kind === "outbound" && column === "party_number" && { retry: false }),
  });
};

export const useOmegaStockItems = (kind, documentId) =>
  useQuery({
    queryKey: ["omega-stock", "items", kind, documentId],
    queryFn: () => getOmegaStockItems(kind, documentId),
    enabled: Boolean(kind && documentId),
  });

export const useOmegaStockFiles = (kind, documentId) =>
  useQuery({
    queryKey: ["omega-stock", "files", kind, documentId],
    queryFn: () => getOmegaStockFiles(kind, documentId),
    enabled: Boolean(kind && documentId),
  });
