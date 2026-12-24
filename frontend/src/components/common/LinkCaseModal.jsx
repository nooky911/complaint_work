import { DOCUMENT_LABELS, SEARCH_LABELS } from "../../constants/labels";
import { useState } from "react";
import { useLocation } from "react-router-dom";
import { createPortal } from "react-dom";
import { Search, X, Copy, FileText, Train } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import api from "../../api/api";
import { attachmentKey, fileApi } from "../../api/files";
import { formatApiError } from "../../utils/formatters";
import { CasePagination } from "../shared/CasePagination";
import { useDebouncedValue } from "../../hooks/useDebounce";
import { ErrorToast } from "../Toast/ErrorToast";

export const LinkCaseModal = ({
  isOpen,
  onClose,
  onSelect,
  currentCaseId,
  currentFiles = [],
  validateFiles,
}) => {
  const location = useLocation();
  const direction = location.pathname.startsWith("/train") ? "train" : "loco";
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const debouncedSearch = useDebouncedValue(searchTerm.trim(), 400);
  const waiting = searchTerm.trim() !== debouncedSearch;
  const [isProcessing, setIsProcessing] = useState(false);
  const [toastConfig, setToastConfig] = useState({
    show: false,
    title: "",
    message: "",
    type: "info",
  });

  const limit = 50;
  const { data, isLoading, isError } = useQuery({
    queryKey: ["cases_list_for_link", direction, debouncedSearch, page],
    queryFn: async ({ signal }) => {
      const train = direction === "train";
      const response = await api.get(train ? "/train/cases" : "/cases/", {
        signal,
        params: train
          ? { search: debouncedSearch, page, limit }
          : { link_search: debouncedSearch, skip: (page - 1) * limit, limit },
      });
      return response.data;
    },
    enabled: isOpen && !waiting,
    staleTime: 0,
    gcTime: 0,
  });

  const filteredCases = (data?.items || []).filter((c) => c.id !== currentCaseId);
  const totalPages = Math.ceil((data?.total || 0) / limit);

  const handleSelectCase = async (selectedCase) => {
    if (isProcessing) return;
    setIsProcessing(true);
    setToastConfig((prev) => ({ ...prev, show: false }));
    try {
      const allFiles = await fileApi.getFiles(selectedCase.id);
      const primaryFiles = allFiles.filter((f) => f.category === "primary");

      if (primaryFiles.length === 0) {
        setToastConfig({
          show: true,
          title: "Внимание",
          message: "В выбранном случае нет первичных документов!",
          type: "warning",
        });
        return;
      }

      const attached = new Set(currentFiles.map(attachmentKey));
      const pending = primaryFiles.filter((file) => {
        const key = attachmentKey(file);
        if (attached.has(key)) return false;
        attached.add(key);
        return true;
      });
      const errors = validateFiles(pending);
      if (errors.length) {
        setToastConfig({
          show: true,
          title: "Невозможно прикрепить документы",
          message: errors.join("; "),
          type: "warning",
        });
        return;
      }

      if (pending.length === 0) {
        setToastConfig({
          show: true,
          title: DOCUMENT_LABELS.alreadyAttached,
          message: "Все документы из этого случая уже есть в вашем списке.",
          type: "info",
        });
      } else {
        for (const file of pending) await onSelect(file.id, file);
        onClose();
      }
    } catch (error) {
      setToastConfig({
        show: true,
        title: "Ошибка",
        message: formatApiError(error, "Не удалось прикрепить документы. Повторите попытку."),
        type: "error",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <>
      <ErrorToast
        show={toastConfig.show}
        onClose={() => setToastConfig((prev) => ({ ...prev, show: false }))}
        title={toastConfig.title}
        message={toastConfig.message}
        type={toastConfig.type}
      />
      <div className="fixed inset-0 z-70 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
        <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
          {/* Шапка */}
          <div className="flex items-center justify-between border-b border-gray-200 bg-slate-50 px-6 py-4">
            <div className="flex items-center gap-2 text-slate-800">
              <Copy className="h-5 w-5 text-indigo-600" />
              <h3 className="text-lg font-bold">
                Импорт первички из другого случая
              </h3>
            </div>
            <button
              onClick={onClose}
              disabled={isProcessing}
              className="rounded-full p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-50"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Поиск */}
          <div className="border-b border-gray-200 p-4">
            <div className="relative">
              <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder={
                  direction === "train"
                    ? "Поиск по номеру случая..."
                    : "Поиск по номеру случая или локомотива..."
                }
                value={searchTerm}
                maxLength={direction === "train" ? 10 : 100}
                onChange={(e) => {
                  setPage(1);
                  setSearchTerm(
                    direction === "train"
                      ? e.target.value.replace(/\D/g, "")
                      : e.target.value,
                  );
                }}
                className="w-full rounded-lg border border-gray-300 bg-white py-2 pr-4 pl-9 text-sm font-bold text-slate-900 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Список случаев */}
          <div className="custom-scrollbar flex-1 overflow-y-auto p-4">
            {waiting || isLoading ? (
              <div className="flex h-32 items-center justify-center">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent"></div>
              </div>
            ) : isError ? (
              <p role="alert" className="p-4 text-sm text-red-600">Не удалось загрузить случаи.</p>
            ) : filteredCases.length === 0 ? (
              <div className="flex h-32 flex-col items-center justify-center text-slate-400">
                <FileText className="mb-2 h-8 w-8 opacity-50" />
                <p className="text-sm">{SEARCH_LABELS.noCases}</p>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredCases.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between rounded-lg border border-gray-200 p-3 transition-colors hover:border-indigo-300 hover:bg-indigo-50/30"
                  >
                    <div className="flex flex-col">
                      <span className="text-sm font-bold text-slate-700">
                        Случай #{c.display_number || c.id}
                      </span>
                      <span className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                        <Train className="h-3 w-3" />{" "}
                        {direction === "train" ? "Электропоезд:" : "Локомотив:"}{" "}
                        {c.train?.train_number ||
                          c.locomotive_number ||
                          "Не указан"}
                      </span>
                    </div>
                    <button
                      onClick={() => handleSelectCase(c)}
                      disabled={isProcessing}
                      className="ml-4 shrink-0 rounded-md bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:opacity-50"
                    >
                      {isProcessing ? "Копирование..." : "Прикрепить файлы"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          {totalPages > 1 && !waiting && (
            <div className="flex justify-center border-t border-gray-200">
              <CasePagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
            </div>
          )}
        </div>
      </div>
    </>,
    document.body,
  );
};
