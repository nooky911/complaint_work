import { useEffect, useMemo } from "react";
import { ACTION_LABELS, FEEDBACK_LABELS, PASSPORT_LABELS, REPAIR_FIELDS_LABELS } from "../../constants/labels";
import { Tooltip } from "../../utils/Tooltip";
import { formatApiError, formatSerialNumber, replacementSerialLabel } from "../../utils/formatters";
import { isValidManufactureDate } from "../../utils/validators.js";
import { DataField, EditableField, SearchableSelect } from "../inputs/index.jsx";

/** Возвращает сообщение об ошибке загрузки паспортных позиций */
const errorText = (error) =>
  formatApiError(error, PASSPORT_LABELS.positionsLoadError);
/** Сравнивает выбранные данные паспорта */
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Показывает общий состав замены из локомотивного или поездного расчёта */
export function PassportReplacementRows({ data, updateField, query }) {
  const plan = query.data;
  const values = useMemo(
    () => data.replacement_items || [],
    [data.replacement_items],
  );
  useEffect(() => {
    if (!plan || query.isFetching) return;
    const next = plan.map((row) => {
      const saved = values.find((x) => x.node_id === row.node_id);
      return {
        node_id: row.node_id,
        version: row.version,
        equipment_id: saved && (saved.equipment_id === row.equipment_id || row.allowed_types.some((type) => type.id === saved.equipment_id))
          ? saved.equipment_id : row.equipment_id,
        serial_number: saved?.serial_number ?? null,
        manufacture_date_text: saved?.manufacture_date_text ?? null,
      };
    });
    if (!same(next, values)) updateField("replacement_items", next);
  }, [plan, query.isFetching, values, updateField]);
  useEffect(() => {
    const invalid =
      query.isError ||
      query.isFetching ||
      !plan ||
      plan.some((row) => {
        const value = values.find((x) => x.node_id === row.node_id);
        return (
          !value ||
          (row.required_serial &&
            (!value.serial_number?.trim() ||
              ["б/н", "-", "—"].includes(
                value.serial_number.trim().toLowerCase(),
              ))) ||
          !isValidManufactureDate(value.manufacture_date_text)
        );
      });
    if (data._passport_replacement_invalid !== invalid)
      updateField("_passport_replacement_invalid", invalid);
  }, [
    query.isError,
    query.isFetching,
    plan,
    values,
    data._passport_replacement_invalid,
    updateField,
  ]);
  if (query.isError)
    return (
      <p role="alert" className="text-xs text-red-700">
        {errorText(query.error)}{" "}
        <button
          type="button"
          onClick={() => query.refetch()}
          className="underline"
        >
          {ACTION_LABELS.retry}
        </button>
      </p>
    );
  if (!plan)
    return (
      <p className="text-xs text-slate-500">Расчёт установленного состава…</p>
    );
  /** Обновляет поле установленного экземпляра */
  const change = (row, field, value) =>
    updateField(
      "replacement_items",
      values.map((x) =>
        x.node_id === row.node_id ? { ...x, [field]: value || null } : x,
      ),
    );
  return (
    <div className="space-y-3">
      {plan.some((r) => r.scope === "kmb") && (
        <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
          Замена КМБ. Номера КП и ТЭД обязательны. Остальные номера и даты можно
          заполнить позже.
        </p>
      )}
      {plan.map((row, index) => {
        const value = values.find((x) => x.node_id === row.node_id) || row;
        const parentInPlan = plan.some((p) => p.node_id === row.parent_node_id);
        return (
          <div
            key={row.node_id}
            style={{ marginLeft: Math.min(row.depth || 0, 6) * 12 }}
            className={`space-y-2 rounded-lg border border-emerald-200 bg-white p-3 ${parentInPlan ? "border-l-4" : ""}`}
          >
            {(index === 0 || plan[index - 1].group_key !== row.group_key) && (
              <p className="text-sm font-bold text-emerald-800">
                {data.direction === "train" ? "" : "Секция "}{row.context.section_name} ·{" "}
                {row.scope === "kmb"
                  ? `КМБ, КП${row.context.kp}`
                  : row.position}
              </p>
            )}
            <p className="text-sm font-bold text-slate-900">
              {row.label}
              {row.required_serial ? " *" : ""}
            </p>
            {row.allowed_types.length > 1 && (
              <SearchableSelect
                label="Установленный тип"
                options={row.allowed_types}
                value={value.equipment_id}
                onChange={(id) => change(row, "equipment_id", id)}
              />
            )}
            <div className="grid grid-cols-2 gap-3">
              <EditableField
                label={replacementSerialLabel(
                  data?.repair_type_id || data?.repair_type?.id,
                  row.role === "element",
                )}
                isEditing
                maxLength={255}
                value={value.serial_number || ""}
                onChange={(serial) => change(row, "serial_number", serial)}
                placeholder={row.required_serial ? "Обязательно" : "Неизвестен"}
              />
              <EditableField
                label={REPAIR_FIELDS_LABELS.manufacture_date}
                isEditing
                maxLength={100}
                value={value.manufacture_date_text || ""}
                onChange={(date) => {
                  if (isValidManufactureDate(date))
                    change(row, "manufacture_date_text", date);
                }}
                placeholder="мм.гггг"
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Показывает выбранные или установленные экземпляры в случае */
export function PassportInstanceSummary({
  items = [],
  installed = false,
  equipmentReplacement = false,
  groupLabel = REPAIR_FIELDS_LABELS.section,
}) {
  // При просмотре замены КМБ оставляем только колёсную пару и тяговый двигатель
  const visibleItems = items.filter((item) => {
    if (!installed || item.scope !== "kmb") return true;
    const name =
      item.tree_name || item.context?.path?.split(" / ").at(-1) || "";
    return /кол[её]сная\s+пара|тяговый\s+(?:электро)?двигатель|(?:электро)?двигатель\s+тяговый/i.test(
      name,
    );
  });
  if (!visibleItems.length) return null;
  const sections = new Map();
  for (const item of visibleItems) {
    const section = item.context?.section_name || "—";
    const key = item.context?.section ?? section;
    if (!sections.has(key)) sections.set(key, { name: section, items: [] });
    sections.get(key).items.push(item);
  }
  return (
    <div className="space-y-4">
      {[...sections].map(([key, section]) => (
        <div
          key={key}
          className="grid grid-cols-1 gap-4 border-b-2 border-slate-300 pb-4 last:border-b-0 last:pb-0 sm:grid-cols-[max-content_minmax(0,1fr)]"
        >
          <div
            className={`flex flex-col justify-center${section.items.length === 1 ? " sm:justify-end" : ""}`}
          >
            <div className="grid w-max">
              <span
                aria-hidden="true"
                className="invisible col-start-1 row-start-1 border border-transparent px-3 text-sm font-medium"
              >
                {groupLabel === REPAIR_FIELDS_LABELS.wagon ? REPAIR_FIELDS_LABELS.wagon : "Бустер"}
              </span>
              <div className="col-start-1 row-start-1 [&_label]:ml-0 [&_label]:text-center [&_span]:text-center">
                <DataField label={groupLabel} value={section.name} />
              </div>
            </div>
          </div>
          <div className="min-w-0 space-y-3">
            {[...section.items]
              .sort(
                (a, b) =>
                  Number(a.role === "element") - Number(b.role === "element"),
              )
              .map((item) => {
                const element = item.role === "element";
                const state = installed ? item : item.state;
                const caption = item.context?.caption;
                const name = state?.equipment_name?.replaceAll("_", " ") || "—";
                return (
                  <div
                    key={`${item.role || "installed"}-${item.node_id}`}
                    className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)] sm:items-end"
                  >
                    <Tooltip
                      overflowOnly
                      text={`${name}${caption && caption !== "Позиция" ? ` · ${caption}` : ""}`}
                    >
                      <DataField
                        label={element ? REPAIR_FIELDS_LABELS.element : REPAIR_FIELDS_LABELS.component}
                        value={`${name}${caption && caption !== "Позиция" ? ` · ${caption}` : ""}`}
                      />
                    </Tooltip>
                    <Tooltip
                      overflowOnly
                      text={formatSerialNumber(state?.serial_number)}
                    >
                      <DataField
                        label={replacementSerialLabel(
                          equipmentReplacement ? 1 : 2,
                          element,
                        )}
                        value={formatSerialNumber(state?.serial_number)}
                      />
                    </Tooltip>
                    <DataField
                      label={REPAIR_FIELDS_LABELS.manufacture_date}
                      value={state?.manufacture_date_text}
                    />
                  </div>
                );
              })}
          </div>
        </div>
      ))}
    </div>
  );
}

export function PassportCompositionWarning({ changed, refreshing, error, refresh }) {
  if (!changed) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-6 py-3 text-sm text-amber-900">
      <span>
        {error
          ? "Не удалось обновить состав паспорта. Повторите попытку."
          : "Состав выбранного паспорта изменился. Обновите выбор оборудования перед сохранением."}
      </span>
      <button
        type="button"
        disabled={refreshing}
        onClick={refresh}
        className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold hover:bg-amber-100 disabled:opacity-60"
      >
        {refreshing ? FEEDBACK_LABELS.updating : "Обновить выбор оборудования"}
      </button>
    </div>
  );
}
