export function CountBadge({ count, inverted = false, neutral = false }) {
  if (neutral) {
    return (
      <span className="shrink-0 rounded-full bg-slate-300 px-1.5 text-xs text-slate-900 tabular-nums">
        {count}
      </span>
    );
  }

  return (
    <span
      className={`ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold ${inverted ? "bg-white text-indigo-600" : "bg-indigo-600 text-white shadow-sm ring-1 ring-white"}`}
    >
      <span
        className={`translate-x-[0.5px] leading-none tabular-nums ${inverted ? "" : "-translate-y-[0.5px]"}`}
      >
        {count}
      </span>
    </span>
  );
}
