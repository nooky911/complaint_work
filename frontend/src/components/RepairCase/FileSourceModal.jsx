import { createPortal } from "react-dom";
import { Copy, Link, UploadCloud, X } from "lucide-react";
import { ACTION_LABELS, DOCUMENT_LABELS } from "../../constants/labels";

export function FileSourceModal({ copy = false, fileInputRef, onClose, onImport }) {
  const ImportIcon = copy ? Copy : Link;
  return createPortal(
    <div
      className="fixed inset-0 z-9999 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="animate-in zoom-in-95 w-full max-w-sm rounded-xl bg-white p-6 shadow-2xl duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-black tracking-wider text-slate-800 uppercase">
            {DOCUMENT_LABELS.upload}
          </h3>
          <button
            onClick={onClose}
            className="rounded-full p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-col gap-3">
          <button
            onClick={() => {
              onClose();
              fileInputRef.current.click();
            }}
            className="flex items-center gap-3 rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 text-left font-semibold text-indigo-700 transition-all hover:bg-indigo-100"
          >
            <UploadCloud className="h-5 w-5 text-indigo-600" />
            <div className="flex flex-col">
              <span className="text-sm">{copy ? "С компьютера" : "Загрузить с компьютера"}</span>
              <span className="text-[11px] font-normal text-slate-500">
                {copy ? "Загрузить локальный файл" : "Выбрать локальный файл"}
              </span>
            </div>
          </button>

          <button
            onClick={() => {
              onClose();
              onImport();
            }}
            className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 text-left font-semibold text-emerald-700 transition-all hover:bg-emerald-100"
          >
            <ImportIcon className="h-5 w-5 text-emerald-600" />
            <div className="flex flex-col">
              <span className="text-sm">{copy ? "Импорт из случая" : "Выбрать из загруженных"}</span>
              <span className="text-[11px] font-normal text-slate-500">
                {copy ? "Скопировать файлы из другого случая" : "Привязать файл из базы данных"}
              </span>
            </div>
          </button>

          <button
            onClick={onClose}
            className="mt-2 rounded-lg border border-gray-300 bg-white py-2 text-center text-sm font-bold text-gray-700 transition-colors hover:bg-gray-50"
          >
            {ACTION_LABELS.cancel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
