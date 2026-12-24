import { useRef, useEffect } from "react";
import { SignpostBig } from "lucide-react";
import locomotiveIcon from "../assets/icons/electric-train.png";
import electricTrainIcon from "../assets/icons/train.png";

// Автоматически расширяемое текстовое поле
export const AutoResizingTextarea = ({
  label,
  labelClassName = "mb-1 ml-1 block text-xs font-bold tracking-wider text-slate-500 uppercase antialiased",
  ariaLabel,
  error = false,
  maxLength,
  value,
  onChange,
  isDisabled,
  placeholder = "-",
  className = "",
}) => {
  const textareaRef = useRef(null);

  // Логика авто-высоты
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${textareaRef.current.scrollHeight}px`;
    }
  }, [value]);

  return (
    <div className="flex w-full flex-col">
      {label && (
        <label className={labelClassName}>
          {label}
        </label>
      )}
      <textarea
        ref={textareaRef}
        aria-label={ariaLabel || label}
        aria-invalid={error || undefined}
        maxLength={maxLength}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={isDisabled}
        rows={1}
        className={`min-h-9.5 w-full resize-none overflow-hidden rounded-lg border px-3 py-2 text-sm font-bold transition-all outline-none ${
          isDisabled
            ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400"
            : error
              ? "border-red-500 bg-white text-slate-900 shadow-sm focus:border-red-600"
              : "border-gray-200 bg-white text-slate-900 shadow-sm focus:border-indigo-500"
        } ${className}`}
      />
    </div>
  );
};

export function DirectionIcon({ direction, className = "" }) {
  const image = { loco: locomotiveIcon, train: electricTrainIcon }[direction];
  if (!image) return <SignpostBig size={14} className={className} aria-hidden="true" />;
  return (
    <span aria-hidden="true" className={`size-4 shrink-0 bg-current ${className}`}
      style={{ mask: `url("${image}") center / contain no-repeat` }} />
  );
}

export function SectionHeaderIcon({ icon: Icon, compact = false, onWhite = false }) {
  return (
    <span className={`inline-flex shrink-0 items-center justify-center rounded-xl bg-indigo-50 ${onWhite ? "text-indigo-800" : "text-indigo-600"} ${compact ? "size-8" : "size-10"}`} aria-hidden="true">
      <Icon size={20} />
    </span>
  );
}

export function TabButton({ active, onClick, label }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`relative pb-3 text-xs font-black tracking-widest uppercase transition-colors ${
        active ? "text-blue-600" : "text-slate-400 hover:text-slate-600"
      }`}
    >
      {label}
    </button>
  );
}
