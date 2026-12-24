const colorClasses = {
  slate: {
    border: "border-slate-300",
    bgFrom: "from-slate-100",
    bgTo: "to-white",
    accent: "bg-slate-600",
    title: "text-slate-700",
  },
  blue: {
    border: "border-blue-100",
    bgFrom: "from-blue-50",
    bgTo: "to-white",
    accent: "bg-[#6766cc]",
    icon: "text-[#6766ca]",
    title: "text-[#6169ac]",
  },
  green: {
    border: "border-green-100",
    bgFrom: "from-green-50",
    bgTo: "to-white",
    accent: "bg-[#22c55e]",
    icon: "text-[#16a34a]",
    title: "text-[#15803d]",
  },
  red: {
    border: "border-red-100",
    bgFrom: "from-red-50",
    bgTo: "to-white",
    accent: "bg-red-500",
    icon: "text-red-700",
    title: "text-red-800",
  },
  orange: {
    border: "border-orange-100",
    bgFrom: "from-orange-50",
    bgTo: "to-white",
    accent: "bg-[#f97316]",
    icon: "text-[#ea580c]",
    title: "text-[#c2410c]",
  },
  purple: {
    border: "border-purple-100",
    bgFrom: "from-purple-50",
    bgTo: "to-white",
    accent: "bg-[#a855f7]",
    icon: "text-[#9333ea]",
    title: "text-[#7c3aed]",
  },
  cyan: {
    border: "border-cyan-100",
    bgFrom: "from-cyan-50",
    bgTo: "to-white",
    accent: "bg-[#0891b2]",
    icon: "text-[#0891b2]",
    title: "text-[#0e7490]",
  },
  yellow: {
    border: "border-yellow-100",
    bgFrom: "from-yellow-50",
    bgTo: "to-white",
    accent: "bg-[#eab308]",
    icon: "text-[#ca8a04]",
    title: "text-[#a16207]",
  },
};

export function ColorBlock({
  blockTitle,
  blockIcon,
  headerActions,
  bareContent = false,
  joinedHeader = false,
  blockColor = "blue",
  contentClassName = "border-slate-200 bg-slate-200/60 p-3",
  children,
}) {
  const colors = colorClasses[blockColor] || colorClasses.blue;
  const joined = joinedHeader && !bareContent;

  return (
    <div className={joined ? undefined : "space-y-3"}>
      {/* Заголовок блока */}
      <div
        className={`relative flex items-center gap-2 rounded-lg border ${colors.border} bg-linear-to-r ${colors.bgFrom} ${colors.bgTo} px-3 py-2 ${joined ? "z-10 shadow-[0_3px_4px_-2px_rgba(15,23,42,0.28)]" : "mb-3 shadow-md"}`}
      >
        <div
          className={`absolute top-0 bottom-0 left-0 w-1 rounded-l-lg ${colors.accent}`}
        ></div>
        {blockIcon}
        <h3
          className={`text-xs font-bold tracking-wider ${colors.title} uppercase`}
        >
          {blockTitle}
        </h3>
        {headerActions}
      </div>

      {/* Контент блока */}
      <div
        className={
          bareContent
            ? "space-y-3"
            : `space-y-3 shadow-sm ${joined ? "mx-2 -mt-px rounded-b-lg border-x border-b sm:mx-4" : "rounded-lg border"} ${contentClassName}`
        }
      >
        {children}
      </div>
    </div>
  );
}
