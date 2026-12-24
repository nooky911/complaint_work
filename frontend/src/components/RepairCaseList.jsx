import { SupplierBadgeContent } from "./common/SupplierBadgeContent";
import { caseOwnerPhotoUrl } from "../hooks/api/useProfilePhoto";
import ShortUserName from "./common/ShortUserName";
import { IncomingTaskIcon } from "./common/IncomingTaskIcon";
import React from "react";
import {
  AlertCircle,
  Send,
  ClipboardList,
  Train,
  Calendar,
  MapPin,
  Package,
  Wrench,
  Mail,
  FileCheck,
  ClipboardCheck,
  Repeat,
} from "lucide-react";

import {
  formatDate,
  getCaseResponsible,
  getText,
  formatSectionMask,
  formatWagonNumbers,
} from "../utils/formatters";
import { useAuth } from "../context/AuthContext";
import { getStatusConfig } from "../utils/statusHelpers";
import { useBusinessDate } from "../hooks/useBusinessDate";
import {
  BLOCK_TITLES,
  CASE_NOTES_LABELS,
  CASE_VIEW_LABELS,
  REPAIR_FIELDS_LABELS,
  SHARED_LABELS,
} from "../constants/labels";

const NumberIcon = () => (
  <span className="text-xl leading-none font-bold text-amber-300 select-none">
    №
  </span>
);

const SectionsIcon = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="4.5" y="6" width="15" height="10" rx="1" />
    <path d="M1 14h3.5M19.5 14H23" />
    <circle cx="7.5" cy="18.5" r="2" />
    <circle cx="16.5" cy="18.5" r="2" />
  </svg>
);

// Вспомогательные компоненты
const DataHeader = ({ label, value, icon: Icon, iconColor }) => (
  <div className="flex items-center gap-2">
    {React.createElement(Icon, { className: `h-6 w-6 ${iconColor}` })}
    <div>
      <p className="text-[10px] font-bold text-purple-50 uppercase">{label}</p>
      <p className="text-xl font-black text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.3)]">
        {value}
      </p>
    </div>
  </div>
);

const EquipmentBlock = ({
  label,
  value,
  serial,
  year,
  icon: Icon,
  color,
  showSerial = false,
}) => (
  <div>
    <div className={`mb-1 flex items-center gap-2 font-bold ${color}`}>
      {React.createElement(Icon, { className: "h-5 w-5" })}
      <span className="text-xs tracking-wider uppercase">{label}</span>
    </div>
    <p className="text-sm leading-tight font-bold text-slate-900">{value}</p>
    {(showSerial || serial) && (
      <p className="mt-1 text-[12px] font-medium text-slate-900">
        зав. №{" "}
        <span className="text-[13px] font-bold text-slate-900">
          {String(serial ?? "").trim() || "б/н"}
          {year ? ` (${year})` : ""}
        </span>
      </p>
    )}
  </div>
);

const DocItem = ({ icon: Icon, label, num, date, summary, color }) => {
  const colorMap = {
    blue: "text-blue-700 border-blue-600",
    indigo: "text-indigo-700 border-indigo-600",
    purple: "text-purple-700 border-purple-600",
    amber: "text-amber-700 border-orange-600",
    emerald: "text-emerald-700 border-emerald-600",
  };

  return (
    <div className="text-sm">
      {React.createElement(Icon, {
        className: `mr-2 inline h-4 w-4 align-text-bottom ${color && colorMap[color] ? colorMap[color].split(" ")[0] : "text-slate-700"}`,
      })}
      <span
        className={`mr-2 text-[12px] font-bold uppercase ${color && colorMap[color] ? colorMap[color].split(" ")[0].replace("600", "700") : "text-slate-900"}`}
      >
        {label}
      </span>
      {num || date ? (
        <div className="flex items-center whitespace-nowrap">
          {num && (
            <span className="mr-1 font-bold text-slate-900">№ {num}</span>
          )}
          {date && (
            <span className="text-slate-900">
              от <span className="font-bold">{formatDate(date)}</span>
            </span>
          )}
        </div>
      ) : (
        <span className="font-bold text-slate-900">—</span>
      )}
      {summary && (
        <p
          className={`mt-1 border-l-2 pl-2 text-[13px] leading-tight font-bold text-slate-900 ${color && colorMap[color] ? colorMap[color].split(" ")[1] : "border-slate-600"}`}
        >
          {typeof summary === "object"
            ? summary.name || summary.summary
            : summary}
        </p>
      )}
    </div>
  );
};

// Оптимизированный компонент карточки
function ActiveTaskBadge({ incoming = 0, outgoing = 0 }) {
  if (!incoming && !outgoing) return null;
  return (
    <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md border border-violet-200 bg-white px-2 text-xs font-bold text-violet-900 shadow-sm">
      <ClipboardList size={15} className="text-violet-600" aria-hidden="true" />
      Задача
      {incoming > 0 && (
        <span
          className="inline-flex items-center gap-0.5 rounded-sm bg-blue-100 px-1.5 text-blue-800"
          title="Назначены мне"
        >
          <span className="sr-only">Назначены мне: </span>
          <IncomingTaskIcon size={13} aria-hidden="true" />
          {incoming}
        </span>
      )}
      {outgoing > 0 && (
        <span
          className="inline-flex items-center gap-0.5 rounded-sm bg-orange-100 px-1.5 text-orange-800"
          title="Назначены мной"
        >
          <span className="sr-only">Назначены мной: </span>
          <Send size={13} aria-hidden="true" />
          {outgoing}
        </span>
      )}
    </span>
  );
}

const CaseCard = React.memo(
  ({
    item,
    index,
    onCaseClick,
    restricted,
    onControl,
    businessDate,
    statusRules,
  }) => {
    const ribbonFill = React.useId();
    const isTrain = item.direction === "train";
    const status = React.useMemo(
      () => getStatusConfig(item, businessDate, statusRules),
      [item, businessDate, statusRules],
    );
    const StatusIcon = status.icon;

    const formattedData = React.useMemo(
      () => ({
        displayNumber: item.display_number,
        status: item.status || "Ожидает отправки уведомления поставщику",
        responsible: getCaseResponsible(item),
        locomotiveModel: isTrain
          ? item.card_view?.model || "—"
          : getText(item.locomotive_model),
        locomotiveNumber: isTrain
          ? item.train?.train_number || "—"
          : item.locomotive_number || "—",
        sections: isTrain
          ? formatWagonNumbers(item.train?.wagon_names)
          : formatSectionMask(item.section_mask),
        regionalCenter: getText(item.regional_center),
        faultDate: formatDate(item.fault_date),
        supplier: getText(item.supplier),
        equipment: isTrain
          ? `${item.card_view?.equipment || "—"}${item.component_quantity > 1 ? ` (${item.component_quantity} шт.)` : ""}`
          : `${item.component_equipment?.parent ? getText(item.component_equipment.parent) + " " : ""}${getText(item.component_equipment)}${item.component_quantity > 1 ? ` (${item.component_quantity} шт.)` : ""}`,
        element: isTrain
          ? `${item.card_view?.element || "—"}${item.element_quantity > 1 ? ` (${item.element_quantity} шт.)` : ""}`
          : item.element_equipment
            ? `${getText(item.element_equipment)}${item.element_quantity > 1 ? ` (${item.element_quantity} шт.)` : ""}`
            : "—",
        malfunction: getText(item.malfunction),
      }),
      [item, isTrain],
    );

    return (
      <div
        onClick={() => onCaseClick(item, index)}
        className="group relative min-h-70 shrink-0 cursor-pointer overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm transition-all duration-200 hover:border-purple-400 hover:shadow-lg active:scale-[0.99]"
      >
        <div className="card-header relative p-3 text-white">
          {onControl && (
            <svg
              viewBox="0 0 24 24"
              aria-label={CASE_VIEW_LABELS.controlled}
              role="img"
              className="pointer-events-none absolute -top-1 right-1 h-8 w-8 drop-shadow-[0_3px_3px_rgba(15,23,42,0.65)] sm:-top-1.5 sm:right-auto sm:left-2/3 sm:h-12 sm:w-12"
            >
              <defs>
                <linearGradient id={ribbonFill} x2="0" y2="1">
                  <stop offset="0" stopColor="#b91c1c" />
                  <stop offset="0.22" stopColor="#ff5440" />
                  <stop offset="0.42" stopColor="#e32222" />
                  <stop offset="1" stopColor="#9f1319" />
                </linearGradient>
              </defs>
              <path d="M6 3H18V21L12 17L6 21Z" fill={`url(#${ribbonFill})`} />
              <path
                d="M7.1 3V19L12 15.8L16.9 19V3"
                fill="none"
                stroke="#ffba79"
                strokeWidth="0.45"
                strokeDasharray="0.85 0.45"
                strokeLinecap="round"
              />
            </svg>
          )}
          <div className="mb-1.5 flex items-center justify-between">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-[18px] font-bold drop-shadow-[0_2px_2px_rgba(0,0,0,0.4)]">
                #{formattedData.displayNumber}
              </span>
              {!restricted && (!isTrain || item.status) && (
                <div
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold tracking-wide uppercase shadow-sm ${status.style}`}
                >
                  <StatusIcon className="h-4 w-4" />
                  {formattedData.status}
                </div>
              )}
              {!restricted && item.task_counts && (
                <ActiveTaskBadge {...item.task_counts} />
              )}
            </div>
            {!restricted && (
              <div
                title={CASE_VIEW_LABELS.responsible}
                className="flex items-center gap-2 rounded-md border-l-4 border-l-indigo-400 bg-white px-3 py-1 shadow-lg ring-1 ring-black/5"
              >
                <ShortUserName
                  name={formattedData.responsible.name}
                  userId={formattedData.responsible.id}
                  photoUrl={caseOwnerPhotoUrl(
                    item.id,
                    formattedData.responsible.id,
                    item.owner_avatar_grant,
                  )}
                  fallback={CASE_VIEW_LABELS.system}
                  className="text-[11px] font-extrabold text-slate-900 uppercase"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <DataHeader
              label={isTrain ? SHARED_LABELS.train_type : "Тип эл-за"}
              value={formattedData.locomotiveModel}
              icon={Train}
              iconColor="text-cyan-300"
            />
            <DataHeader
              label="Номер"
              value={formattedData.locomotiveNumber}
              icon={NumberIcon}
              iconColor="text-amber-300"
            />
            <DataHeader
              label={
                isTrain
                  ? REPAIR_FIELDS_LABELS.wagon
                  : REPAIR_FIELDS_LABELS.section
              }
              value={formattedData.sections}
              icon={SectionsIcon}
              iconColor="text-violet-300"
            />
            <DataHeader
              label={CASE_VIEW_LABELS.regionalCenterShort}
              value={formattedData.regionalCenter}
              icon={MapPin}
              iconColor="text-rose-300"
            />
            <DataHeader
              label="Дата выявления"
              value={formattedData.faultDate}
              icon={Calendar}
              iconColor="text-emerald-300"
            />

            <div className="ml-auto flex items-center gap-3 rounded-xl border-2 border-violet-300 bg-linear-to-r from-violet-100 to-fuchsia-100 px-3 py-1 shadow-md">
              <SupplierBadgeContent name={formattedData.supplier} />
            </div>
          </div>
        </div>

        <div className="border-b-4 border-blue-400/40 bg-white p-4 text-slate-900">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            <EquipmentBlock
              label={SHARED_LABELS.equipment}
              value={formattedData.equipment}
              showSerial={
                !!(isTrain
                  ? item.train?.equipment_id
                  : item.component_equipment?.id)
              }
              serial={item.component_serial_number_old}
              year={item.component_manufacture_date_old}
              icon={Package}
              color="text-blue-800"
            />
            <EquipmentBlock
              label={REPAIR_FIELDS_LABELS.element}
              value={formattedData.element}
              showSerial={
                !!(isTrain
                  ? item.train?.element_id
                  : item.element_equipment?.id)
              }
              serial={item.element_serial_number_old}
              year={item.element_manufacture_date_old}
              icon={Wrench}
              color="text-indigo-800"
            />
            <EquipmentBlock
              label={REPAIR_FIELDS_LABELS.malfunction}
              value={formattedData.malfunction}
              icon={AlertCircle}
              color="text-red-700"
            />
          </div>
        </div>

        <div className="bg-white p-4 text-slate-900">
          <div
            className={`grid grid-cols-1 gap-4 md:grid-cols-2 ${isTrain ? "lg:grid-cols-4" : "lg:grid-cols-5"}`}
          >
            <DocItem
              icon={Mail}
              label={BLOCK_TITLES.warranty_notification}
              num={item.warranty_work?.notification_number}
              date={item.warranty_work?.notification_date}
              summary={item.warranty_work?.notification_summary}
              color="blue"
            />
            {!isTrain && (
              <DocItem
                icon={Repeat}
                label="Повт. Увед."
                num={item.warranty_work?.re_notification_number}
                date={item.warranty_work?.re_notification_date}
                color="indigo"
              />
            )}
            <DocItem
              icon={Mail}
              label={CASE_NOTES_LABELS.reply}
              num={item.warranty_work?.response_letter_number}
              date={item.warranty_work?.response_letter_date}
              summary={item.warranty_work?.response_summary}
              color="purple"
            />
            <DocItem
              icon={FileCheck}
              label="Рекл. Акт"
              num={item.warranty_work?.claim_act_number}
              date={item.warranty_work?.claim_act_date}
              summary={
                item.warranty_work?.claim_act_number
                  ? item.warranty_work?.decision_summary
                  : null
              }
              color="amber"
            />
            <DocItem
              icon={ClipboardCheck}
              label="АВР"
              num={item.warranty_work?.work_completion_act_number}
              date={item.warranty_work?.work_completion_act_date}
              summary={
                item.warranty_work?.work_completion_act_number
                  ? item.warranty_work?.decision_summary
                  : null
              }
              color="emerald"
            />
          </div>
        </div>
      </div>
    );
  },
);

export function RepairCaseList({
  cases,
  onCaseClick,
  pagination,
  restricted = false,
}) {
  const businessDate = useBusinessDate();
  const { user } = useAuth();
  if (!cases || cases.length === 0) {
    return (
      <div className="flex h-full flex-col gap-4">
        <div className="flex h-28 items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 text-slate-500">
          Записи не найдены
        </div>
        {pagination}
      </div>
    );
  }

  return (
    <div className="space-y-3 p-2 pb-5">
      {cases.map((item, index) => (
        <CaseCard
          key={item.id}
          item={item}
          businessDate={businessDate}
          statusRules={user?.case_status_rules}
          restricted={restricted}
          onControl={item.on_control}
          index={index}
          onCaseClick={onCaseClick}
        />
      ))}
      <div className="mt-2 flex justify-center">{pagination}</div>
    </div>
  );
}
