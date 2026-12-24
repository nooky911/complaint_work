export function CaseEmptyState({
  icon: Icon,
  label,
  compact = false,
  children,
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center ${compact ? "min-h-26.5 py-2" : "py-4"}`}
    >
      <div
        className={`mb-2 grid place-items-center rounded-full bg-white shadow-sm ${compact ? "size-11" : "size-16"}`}
      >
        <Icon
          className={`${compact ? "h-6 w-6" : "h-8 w-8"} text-slate-300`}
          aria-hidden="true"
        />
      </div>
      <p
        className={`${compact ? "" : "mb-2 "}text-xs font-medium tracking-tighter text-slate-500 uppercase`}
      >
        {label}
      </p>
      {children}
    </div>
  );
}
