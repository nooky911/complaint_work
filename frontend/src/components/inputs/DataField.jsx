export function DataField({
  label,
  value,
  fullWidth = false,
  isTextArea = false,
  withShadow = true,
  textColorClassName = "text-gray-900",
  backgroundClassName = "bg-white",
  fontWeightClassName = "font-medium",
}) {
  return (
    <div className={`${fullWidth ? "w-full" : ""}`}>
      {label && (
        <label className="mb-1 ml-1 block text-xs font-bold tracking-wider text-gray-500 uppercase antialiased">
          {label}
        </label>
      )}
      <div
        className={`w-full rounded-lg border border-gray-300 ${backgroundClassName} px-3 py-2 text-sm ${fontWeightClassName} ${textColorClassName} ${withShadow ? "shadow-sm" : ""} ${
          isTextArea
            ? "min-h-9.5 wrap-break-word whitespace-pre-wrap"
            : "flex h-9.5 items-center"
        }`}
      >
        {isTextArea ? (
          value || "—"
        ) : (
          <span className="block w-full truncate">{value || "—"}</span>
        )}
      </div>
    </div>
  );
}
