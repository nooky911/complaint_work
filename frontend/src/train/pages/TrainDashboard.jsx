import { getCaseTargetFromSearch } from "../../utils/userSections";
import { useClearCaseTarget } from "../../hooks/useClearCaseTarget";
import { useLocation } from "react-router-dom";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import api from "../../api/api";
import { useCasesList } from "../../hooks/api/index.jsx";
import { trainEquipmentName } from "../utils/caseFormData";
import { useAuth } from "../../context/AuthContext";
import { Dashboard } from "../../components/shared/Dashboard";
import { DashboardToolbar } from "../../components/shared/DashboardToolbar";
import { FilterSidebar } from "../../components/filters/FilterSidebar";
import { INITIAL_FILTERS } from "../../constants/filters";
import { countActiveFilters } from "../../utils/filterUtils";
import TrainCaseForm from "../components/TrainCaseForm";

/** Показывает поездные случаи существующими карточками локомотивного списка */
export default function TrainDashboard() {
  const { user } = useAuth();
  const clearCaseTarget = useClearCaseTarget();
  const { search: locationSearch, state } = useLocation();
  const { profileFilters, taskTarget, caseTarget = getCaseTargetFromSearch(locationSearch) } = state ?? {};
  const linkedCase = taskTarget ?? caseTarget;
  const [openTaskTarget, setOpenTaskTarget] = useState(Boolean(taskTarget));
  const [isExporting, setIsExporting] = useState(false);
  const [filters, setFilters] = useState(() => ({ ...INITIAL_FILTERS, ...profileFilters, ...(linkedCase ? { case_id: linkedCase.caseId } : {}) }));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterOptions = useQuery({
    queryKey: ["train-filter-options"],
    queryFn: async ({ signal }) =>
      (await api.get("/train/filter-options", { signal, params: { compact: true } })).data,
  });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [sortOrder, setSortOrder] = useState("desc");
  const [manualCase, setSelected] = useState(null);
  const refs = useQuery({
    queryKey: ["train-references"],
    queryFn: async () => (await api.get("/train/references")).data,
  });
  const list = useCasesList(
    { ...filters, search },
    sortOrder,
    page,
    25,
    "train",
  );
  const taskCase = openTaskTarget ? list.data?.items?.find((item) => item.id === taskTarget?.caseId) : null;
  const selected = manualCase || taskCase;
  const selectedCaseNumber = filters.case_id
    ? (linkedCase?.caseId === filters.case_id ? linkedCase.number : null) ??
      list.data?.items?.find(({ id }) => id === filters.case_id)?.display_number
    : search ? Number(search) : null;
  const openingTask = taskCase != null && taskCase.id === selected?.id;
  const canCreate =
    user?.role === "superadmin" ||
    (["train", "both"].includes(user?.direction) && user?.role === "editor");
  const totalPages = Math.max(1, Math.ceil((list.data?.total || 0) / 25));
  // Представление для общих карточек не меняет исходные данные поездного случая
  const cards = useMemo(() => {
    const equipment = new Map(
      (refs.data?.equipment || []).map((e) => [e.id, e]),
    );
    const models = new Map(
      (refs.data?.train_models || []).map((m) => [m.id, m.name]),
    );
    const name = (id) => equipment.get(id)?.name?.replaceAll("_", " ");
    return (list.data?.items || []).map((item) => ({
      ...item,
      card_view: {
        model: models.get(item.train.train_model_id),
        equipment: trainEquipmentName(item.train, equipment),
        element: name(item.train.element_id),
      },
    }));
  }, [list.data, refs.data]);
  return (
    <Dashboard
      cases={cards}
      loading={list.isPending}
      error={list.error || refs.error}
      onRetry={() => {
        list.refetch();
        refs.refetch();
      }}
      onCaseClick={(item) => {
        setOpenTaskTarget(false);
        setSelected(list.data.items.find((c) => c.id === item.id));
      }}
      currentPage={page}
      totalPages={totalPages}
      onPageChange={setPage}
      toolbar={
        <DashboardToolbar
          direction="train"
          onOpenFilters={() => setFiltersOpen(true)}
          activeCount={countActiveFilters({ ...filters, case_id: undefined })}
          handleClearAllFilters={() => {
            clearCaseTarget();
            setOpenTaskTarget(false);
            setSearch("");
            setFilters(INITIAL_FILTERS);
            setPage(1);
          }}
          isExporting={isExporting}
          handleExport={async () => {
            setIsExporting(true);
            try {
              const { exportCasesToExcel } = await import("../../api/export");
              await exportCasesToExcel(
                { ...filters, search },
                "train",
              );
            } catch {
              /* Ошибку показывает общий сервис экспорта */
            } finally {
              setIsExporting(false);
            }
          }}
          sortOrder={sortOrder}
          onSort={() => {
            setSortOrder((v) => (v === "desc" ? "asc" : "desc"));
            setPage(1);
          }}
          quickCaseNumber={selectedCaseNumber}
          onCaseNumberChange={(number) => {
            clearCaseTarget();
            if (filters.case_id) {
              setFilters((current) => ({ ...current, case_id: undefined }));
              setOpenTaskTarget(false);
            }
            setSearch(number ? String(number) : "");
            setPage(1);
          }}
          totalCount={list.data?.total || 0}

          canCreate={canCreate}
          createDisabled={!refs.data}
          onCreate={() => setSelected({})}
        />
      }
    >
      <FilterSidebar
        direction="train"
        isOpen={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        appliedFilters={filters}
        onApply={(value) => {
          if (!value.case_id) {
            clearCaseTarget();
            setOpenTaskTarget(false);
          }
          setFilters(value);
          setPage(1);
        }}
        options={filterOptions.data}
        optionsLoading={filterOptions.isPending}
        optionsError={!!filterOptions.error}
        onRetryOptions={filterOptions.refetch}
      />
      {selected && refs.data && (
        <TrainCaseForm
          initial={selected}
          initialTab={openingTask ? "notes" : "details"}
          initialTaskId={openingTask ? taskTarget?.id : null}
          references={refs.data}
          onClose={() => {
            setOpenTaskTarget(false);
            setSelected(null);
          }}
          onSaved={async (c) => {
            setSelected(c);
            await list.refetch();
          }}
        />
      )}
    </Dashboard>
  );
}
