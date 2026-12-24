import { Building2 } from "lucide-react";
import { getSupplierBrand } from "../../assets/suppliers_logo/registry";
import { REPAIR_FIELDS_LABELS } from "../../constants/labels";

export function SupplierBadgeContent({ name, compact = false }) {
  const { icon, wordmark } = getSupplierBrand(name);
  if (wordmark) {
    return (
      <img
        src={wordmark.src}
        alt={name}
        className={
          wordmark.wide
            ? compact
              ? "h-6 w-auto max-w-36 object-contain"
              : "-mx-2 h-8.5 w-auto max-w-[40vw] object-contain"
            : `w-auto object-contain ${compact ? "h-7.5 max-w-36" : "h-8.75 max-w-40"}`
        }
      />
    );
  }
  return (
    <>
      {icon ? (
        <img
          src={icon}
          alt=""
          className={`size-5 object-contain ${compact ? "scale-150" : "scale-175"}`}
        />
      ) : (
        <Building2 className="size-5 text-violet-600" aria-hidden="true" />
      )}
      <div className={compact ? "flex flex-col" : undefined}>
        <p
          className={`font-bold uppercase ${compact ? "text-[9px] leading-none tracking-widest text-slate-400" : "text-[10px] text-violet-700"}`}
        >
          {REPAIR_FIELDS_LABELS.supplier}
        </p>
        <p
          className={`font-bold text-slate-900 ${compact ? "mt-0.5 text-[13px] leading-tight uppercase" : "text-sm"}`}
        >
          {name}
        </p>
      </div>
    </>
  );
}
