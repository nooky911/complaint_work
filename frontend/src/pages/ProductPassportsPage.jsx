import { SectionPageHeader } from "../components/shared/SectionPageHeader";
import { useEffect, useRef, useState } from "react";
import { BookOpenText, RefreshCw, SearchX } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "../api/api";
import { useToast } from "../hooks/useToast";
import { useAuth } from "../context/AuthContext";
import { formatApiError } from "../utils/formatters";

import { SelectivePassportImportButton } from "../components/productPassports/SelectivePassportImport";
import { PassportSearch } from "../components/productPassports/PassportSearch";
import { PassportTree } from "../components/productPassports/PassportTree";
import {
  useProductPassport,
  useProductPassportModels,
} from "../hooks/api/index.jsx";

const syncButtonClassName = "flex items-center gap-2 rounded-lg bg-[#0064fe] px-4 py-2 text-sm font-medium text-white transition-all hover:bg-blue-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50";
const syncKey = ["passport-sync-status"];
const syncPath = "/product-passports/sync";

function PassportSyncButton() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();
  const notifyOnCompletion = useRef(false);
  const status = useQuery({
    queryKey: syncKey,
    queryFn: async () => (await api.get(syncPath)).data,
    refetchInterval: (query) => query.state.data?.status === "running" ? 3000 : false,
  });
  const start = useMutation({
    mutationFn: async () => (await api.post(syncPath)).data,
    onSuccess: async (data) => {
      await queryClient.cancelQueries({ queryKey: syncKey });
      notifyOnCompletion.current = true;
      queryClient.setQueryData(syncKey, data);
    },
  });
  const result = status.data;
  useEffect(() => {
    if (result?.status !== "finished") return;
    for (const queryKey of [
      ["product-passports"], ["train-passports"], ["references", "locomotive-numbers"],
    ]) {
      queryClient.invalidateQueries({ queryKey });
    }
    if (!notifyOnCompletion.current) return;
    notifyOnCompletion.current = false;
    const loco = result.results?.loco;
    const train = result.results?.train;
    if (!loco || !train || loco.failed || train.errors || train.busy) {
      showError("Обновление паспортов завершилось с ошибками");
    } else {
      showSuccess(`Добавлено паспортов: ${(loco.imported ?? 0) + (train.added ?? 0)}`);
    }
  }, [result, queryClient, showSuccess, showError]);

  const running = start.isPending || result?.status === "running";
  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => start.mutate()}
        disabled={running || status.isPending}
        className={syncButtonClassName}
      >
        <RefreshCw className={`h-4 w-4${running ? " animate-spin" : ""}`} aria-hidden="true" />
        {running ? "Обновление…" : "Обновить"}
      </button>
      {start.isError ? (
        <p role="alert" className="text-right text-xs text-red-600">
          {formatApiError(start.error, "Не удалось запустить обновление")}
        </p>
      ) : status.isError ? (
        <p role="alert" className="text-right text-xs text-red-600">
          Не удалось проверить состояние обновления
        </p>
      ) : null}
    </div>
  );
}

export default function ProductPassportsPage({ direction = "loco" }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [selectedModelId, setSelectedModelId] = useState(null);
  const [selectedPassportId, setSelectedPassportId] = useState(null);
  const {
    data: models = [],
    isLoading: modelsLoading,
    isError: modelsError,
  } = useProductPassportModels(direction);
  const {
    data: passport,
    isLoading: passportLoading,
    isError: passportError,
  } = useProductPassport(selectedPassportId);

  return (
    <div className="flex h-full flex-col">
      <SectionPageHeader
        title="Паспорта изделий"
        onBack={() => navigate(direction === "train" ? "/train" : "/dashboard")}
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-auto bg-gray-50 p-6">
        <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5">
          <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="mb-5 flex flex-wrap items-start gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                <BookOpenText className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-black text-slate-900">
                  Поиск паспорта
                </h2>
                <p className="text-xs text-slate-500">
                  Выберите модель и найдите{" "}
                  {direction === "train" ? "электропоезд" : "локомотив"} по
                  номеру
                </p>
              </div>
              {user?.role === "superadmin" && (
                <div className="ml-auto flex flex-wrap items-start gap-2">
                  <PassportSyncButton />
                  <SelectivePassportImportButton key={direction} direction={direction} buttonClassName={syncButtonClassName} />
                </div>
              )}
            </div>

            {modelsLoading ? (
              <div className="flex h-20 items-center justify-center gap-3 text-xs font-black tracking-wider text-slate-400 uppercase">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
                Загрузка моделей...
              </div>
            ) : modelsError ? (
              <div className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-600">
                Не удалось загрузить модели
              </div>
            ) : (
              <PassportSearch
                direction={direction}
                models={models}
                selectedModelId={selectedModelId}
                onModelChange={setSelectedModelId}
                onPassportSelect={setSelectedPassportId}
              />
            )}
          </section>

          {passportLoading ? (
            <div className="flex min-h-64 flex-1 flex-col items-center justify-center gap-4 rounded-xl border border-gray-200 bg-white">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-600 border-t-transparent" />
              <span className="text-xs font-black tracking-widest text-slate-400 uppercase">
                Загрузка паспорта...
              </span>
            </div>
          ) : passportError ? (
            <div className="rounded-xl border border-red-100 bg-red-50 p-5 text-sm font-semibold text-red-600">
              Не удалось загрузить паспорт
            </div>
          ) : passport ? (
            <PassportTree key={passport.id} passport={passport} />
          ) : (
            <div className="flex min-h-64 flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-50 text-slate-400">
                <SearchX className="h-6 w-6" />
              </div>
              <p className="text-sm font-bold text-slate-600">
                Выберите паспорт для просмотра
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Данные появятся после выбора точного номера{" "}
                {direction === "train" ? "электропоезда" : "локомотива"}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
