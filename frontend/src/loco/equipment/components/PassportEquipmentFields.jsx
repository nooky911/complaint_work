import { ACTION_LABELS, PASSPORT_LABELS } from "../../../constants/labels";
import { PassportReplacementRows } from "../../../components/equipment/PassportCaseEquipment";
import { PassportCorrectionButton } from "../../../components/productPassports/PassportCorrection";
import { PassportSelectionGroup } from "../../../components/equipment/PassportSelectionGroup";
import { useEffect, useMemo } from "react";
import {
  MultiSelectField,
} from "../../../components/inputs/index.jsx";
import { usePassportEquipment } from "../hooks/usePassportEquipment.js";
import {
  formatToDB,
  formatApiError,
  sortOptionsByName,
} from "../../../utils/formatters.js";

/** Возвращает сообщение об ошибке загрузки паспортных позиций */
const errorText = (error) =>
  formatApiError(error, PASSPORT_LABELS.positionsLoadError);
/** Сравнивает выбранные данные паспорта */
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Добавляет дату изготовления в скобках рядом с номером */
const passportOptionName = (option) =>
  `${option.name} (${option.state?.manufacture_date_text || "—"})`;

/** Выбор неисправных экземпляров паспорта по секциям */
export function PassportEquipmentSelector({ data, updateField, query, showError = false }) {
  const links = data.passport_links || [];
  const unavailable = !!query.data && links.some((link) =>
    !query.data[link.role]?.some((option) => option.id === link.node_id),
  );
  const required = useMemo(
    () => query.data?.required_roles || [],
    [query.data],
  );
  useEffect(() => {
    const status = query.isError || unavailable
      ? "error"
      : query.isFetching
        ? "loading"
        : "ready";
    if (
      data._passport_status !== status ||
      !same(data._passport_required_roles, required)
    ) {
      updateField("_passport_status", status, {
        _passport_required_roles: required,
      });
    }
  }, [
    query.isError,
    query.isFetching,
    unavailable,
    data._passport_status,
    data._passport_required_roles,
    required,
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
  if (query.isFetching && !query.data)
    return (
      <p className="text-xs text-slate-500">Загрузка экземпляров паспорта…</p>
    );

  /** Обновляет выбранные экземпляры, количество и даты снятого оборудования */
  const changeSelection = (role, values) => {
    const options = query.data?.[role] || [];
    let next = links.filter((x) => x.role !== role);
    next = next.concat(
      options.filter((option) => values.includes(option.id)).map((option) => {
        const parent =
          role === "element"
            ? next.find(
                (x) =>
                  x.role === "component" &&
                  option.component_node_ids?.includes(x.node_id),
              )
            : null;
        return {
          node_id: option.id,
          role,
          version: option.version,
          parent_node_id: parent?.node_id || null,
          state: option.state,
          context: option.context,
        };
      }),
    );
    if (role === "component") {
      const elementOptions = query.data?.element || [];
      next = next.filter(
        (x) =>
          x.role !== "element" ||
          !required.includes("component") ||
          values.some((id) =>
            elementOptions
              .find((o) => o.id === x.node_id)
              ?.component_node_ids?.includes(id),
          ),
      );
      next = next.map((x) =>
        x.role !== "element"
          ? x
          : {
              ...x,
              parent_node_id:
                values.find((id) =>
                  elementOptions
                    .find((o) => o.id === x.node_id)
                    ?.component_node_ids?.includes(id),
                ) || null,
            },
      );
    }
    const related = {};
    for (const r of ["component", "element"]) {
      const selected = next.filter((x) => x.role === r);
      if (
        !selected.length &&
        !required.includes(r) &&
        !links.some((x) => x.role === r)
      )
        continue;
      related[`${r}_quantity`] = selected.length;
      related[`${r}_serial_number_old`] = selected
        .map((x) => x.state?.serial_number || "б/н")
        .join(", ");
      related[`${r}_manufacture_date_old`] = selected
        .map((x) => x.state?.manufacture_date_text || "—")
        .join(", ");
    }
    if (!next.length) related.replacement_items = [];
    updateField("passport_links", next, related);
  };

  return (
    <div className="space-y-3">
      {unavailable && !query.isFetching && (
        <p role="alert" className="text-xs text-amber-800">
          {PASSPORT_LABELS.compositionChanged}
        </p>
      )}
      {required
        .filter((role) => role !== "element" || data.element_equipment_id)
        .map((role) => (
          <PassportSelectionGroup
            key={role}
            role={role}
            count={links.filter((x) => x.role === role).length}
          >
            {[1, 2, 4, 0].map((section) => {
              const options = sortOptionsByName(
                (query.data?.[role] || []).filter(
                  (x) =>
                    x.context.section === section &&
                    (role !== "element" ||
                      !required.includes("component") ||
                      links.some(
                        (l) =>
                          l.role === "component" &&
                          x.component_node_ids?.includes(l.node_id),
                      )),
                ),
              );
              if (!options.length) return null;
              const selected = options
                .map((option) =>
                  links.find((x) => x.role === role && x.node_id === option.id),
                )
                .filter(Boolean);
              return (
                <div key={section} className="space-y-2">
                  <MultiSelectField
                    label={
                      section
                        ? `Секция ${options[0].context.section_name}`
                        : "Общее оборудование"
                    }
                    options={options.map((o) => ({
                      ...o,
                      name: passportOptionName(o),
                    }))}
                    selectedValues={selected.map((x) => x.node_id)}
                    error={showError && !links.some((link) => link.role === role)}
                    onChange={(values) =>
                      changeSelection(role, [
                        ...links
                          .filter(
                            (x) =>
                              x.role === role &&
                              !options.some((o) => o.id === x.node_id),
                          )
                          .map((x) => x.node_id),
                        ...values,
                      ])
                    }
                    allowClear
                    placeholder={PASSPORT_LABELS.selectSerialNumbers}
                  />
                  {selected.length === 1 && links.filter((link) => link.role === role).length === 1 && (
                    <div className="flex justify-end">
                      <PassportCorrectionButton
                        passportId={data.passport_id}
                        nodeId={selected[0].node_id}
                        direction="loco"
                        caseContext={{
                          case_id: data.id || null,
                          case_fault_date: formatToDB(data.fault_date) || null,
                          expected_case_revision: data.expected_revision || null,
                        }}
                        onSaved={(result) => {
                          if (result.case_revision != null) {
                            updateField("expected_revision", result.case_revision);
                          }
                          const option = result.position;
                          if (option && option.equipment_id === data[`${role}_equipment_id`]) {
                            updateField("passport_links", links.map((link) =>
                              link === selected[0]
                                ? { ...link, version: option.version ?? link.version, state: { ...link.state, ...option } }
                                : link,
                            ), data.id ? {} : {
                              [`${role}_serial_number_old`]: option.serial_number || "б/н",
                              [`${role}_manufacture_date_old`]: option.manufacture_date_text || "—",
                            });
                          }
                        }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
            {!(query.data?.[role] || []).length && (
              <p className="text-xs text-amber-800">
                В выбранной секции нет экземпляров этого типа.
              </p>
            )}
          </PassportSelectionGroup>
        ))}
    </div>
  );
}

/** Заполнение установленного оборудования по рассчитанному составу замены */
export function PassportReplacementFields({ data, updateField }) {
  const query = usePassportEquipment(data, true);
  return <PassportReplacementRows data={data} updateField={updateField} query={query} />;
}
