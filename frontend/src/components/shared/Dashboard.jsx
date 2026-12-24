import { useEffect, useRef, useState } from "react";
import { ArrowUp } from "lucide-react";
import { ACTION_LABELS, NAVIGATION_LABELS } from "../../constants/labels";
import { RepairCaseList } from "../RepairCaseList";
import { CasePagination } from "./CasePagination";

/** Общая страница списка случаев с панелью и формами выбранного направления */
export function Dashboard({
  toolbar,
  cases,
  loading,
  error,
  onRetry,
  restricted = false,
  onCaseClick,
  currentPage,
  totalPages,
  onPageChange,
  children,
}) {
  const [isScrolled, setIsScrolled] = useState(false);
  const dashboardRef = useRef(null);
  const scrollRef = useRef(null);

  useEffect(() => {
    const scroller = dashboardRef.current?.closest("main")?.parentElement;
    if (!scroller) return;
    scrollRef.current = scroller;
    const update = () => setIsScrolled(scroller.scrollTop > 0);
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", update);
      scrollRef.current = null;
    };
  }, []);

  return (
    <div ref={dashboardRef} className="case-list-dashboard flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1">
        <div
          className={`sticky top-0 z-30 pt-2 pb-0.5 motion-safe:transition-colors ${
            isScrolled ? "bg-gray-50/65 backdrop-blur-md" : "bg-gray-50"
          }`}
        >
          {toolbar}
          {isScrolled && (
            <button
              type="button"
              data-open="true"
              title={NAVIGATION_LABELS.backToTop}
              aria-label={NAVIGATION_LABELS.backToTop}
              onClick={() => scrollRef.current?.scrollTo({
                top: 0,
                behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
              })}
              className="dropdown-reveal absolute inset-x-0 top-full mx-auto mt-1 grid size-12 place-items-center rounded-full border border-white bg-[#245BC5] text-white shadow-xl shadow-slate-900/30 hover:bg-[#1D4CA8]"
            >
              <ArrowUp className="size-6" strokeWidth={3} aria-hidden="true" />
            </button>
          )}
        </div>
        {loading && cases.length === 0 ? (
          <div
            role="status"
            className="flex h-64 animate-pulse flex-col items-center justify-center gap-4"
          >
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-600 border-t-transparent" />
            <span className="text-xs font-bold tracking-widest text-slate-400 uppercase">
              Синхронизация данных...
            </span>
          </div>
        ) : error ? (
          <div
            role="alert"
            className="mx-2 rounded-lg bg-red-50 p-3 text-red-700"
          >
            Не удалось загрузить данные.{" "}
            <button onClick={onRetry}>{ACTION_LABELS.retry}</button>
          </div>
        ) : (
          <RepairCaseList
            cases={cases}
            restricted={restricted}
            onCaseClick={onCaseClick}
            pagination={
              <CasePagination
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={onPageChange}
              />
            }
          />
        )}
      </div>
      {children}
    </div>
  );
}
