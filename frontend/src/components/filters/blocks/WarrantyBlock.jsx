import { FilterSearchField } from "../FilterSearchField";
import { MultiSelectField } from "../../inputs/index.jsx";
import {
  ACTION_LABELS,
  DOCUMENT_LABELS,
  REPAIR_FIELDS_LABELS,
  SEARCH_LABELS,
} from "../../../constants/labels";

export const WarrantyBlock = ({
  filters,
  options,
  updateFilter,
  direction = "loco",
}) => {
  return (
    <>
      {/* 1. Уведомление */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <FilterSearchField
            allowEmpty
            label="№ Ув-ия"
            field="notification_number"
            options={options?.notification_numbers}
            placeholder="№"
          />
          <FilterSearchField
            allowEmpty
            label="Дата ув-ия"
            field="notification_date"
            options={options?.notification_dates}
            placeholder={ACTION_LABELS.select}
          />
        </div>
        <MultiSelectField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.summary}
          selectedValues={filters.notification_summary_id}
          options={options?.notification_summaries}
          onChange={(v) => updateFilter("notification_summary_id", v)}
          placeholder={SEARCH_LABELS.allOptions}
        />
      </div>

      <div className="h-px w-full bg-slate-300/30" />

      {direction !== "train" && (
        <>
          {/* 2. Повторное уведомление */}
          <div className="grid grid-cols-2 gap-3">
            <FilterSearchField
              allowEmpty
              label="№ повт. ув-ия"
              field="re_notification_number"
              options={options?.re_notification_numbers}
              placeholder="№"
            />
            <FilterSearchField
              allowEmpty
              label="Дата повт."
              field="re_notification_date"
              options={options?.re_notification_dates}
              placeholder={ACTION_LABELS.select}
            />
          </div>

          <div className="h-px w-full bg-slate-300/30" />
        </>
      )}
      {/* 3. Письмо-ответ */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <FilterSearchField
            allowEmpty
            label="№ Ответа"
            field="response_letter_number"
            options={options?.response_letter_numbers}
            placeholder="№"
          />
          <FilterSearchField
            allowEmpty
            label="Дата ответа"
            field="response_letter_date"
            options={options?.response_letter_dates}
            placeholder={ACTION_LABELS.select}
          />
        </div>
        <MultiSelectField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.summary}
          selectedValues={filters.response_summary_id}
          options={options?.response_summaries}
          onChange={(v) => updateFilter("response_summary_id", v)}
          placeholder={SEARCH_LABELS.allOptions}
        />
      </div>

      <div className="h-px w-full bg-slate-300/30" />

      {/* 4. Акт РА (Рекламационный) */}
      <div className="grid grid-cols-2 gap-3">
        <FilterSearchField
          allowEmpty
          label="№ РА"
          field="claim_act_number"
          options={options?.claim_act_numbers}
          placeholder="№"
        />
        <FilterSearchField
          allowEmpty
          label="Дата РА"
          field="claim_act_date"
          options={options?.claim_act_dates}
          placeholder={ACTION_LABELS.select}
        />
      </div>

      <div className="h-px w-full bg-slate-300/30" />

      {/* 5. АВР и Решение */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <FilterSearchField
            allowEmpty
            label="№ АВР"
            field="work_completion_act_number"
            options={options?.work_completion_act_numbers}
            placeholder="№"
          />
          <FilterSearchField
            allowEmpty
            label="Дата АВР"
            field="work_completion_act_date"
            options={options?.work_completion_act_dates}
            placeholder={ACTION_LABELS.select}
          />
        </div>
        <MultiSelectField
          allowEmpty
          label={REPAIR_FIELDS_LABELS.summary}
          selectedValues={filters.decision_summary_id}
          options={options?.decision_summaries}
          onChange={(v) => updateFilter("decision_summary_id", v)}
          placeholder="Все решения"
        />
      </div>

      <div className="h-px w-full bg-slate-300/30" />

      {direction !== "train" && (
        <>
          {/* 6. Акт исследования */}
          <div className="space-y-3">
            <MultiSelectField
              allowEmpty
              label={DOCUMENT_LABELS.researchStatus}
              selectedValues={filters.research_status_id}
              options={options?.research_statuses}
              onChange={(v) => updateFilter("research_status_id", v)}
              placeholder="Все статусы"
            />
            <MultiSelectField
              allowEmpty
              label={DOCUMENT_LABELS.researchReason}
              selectedValues={filters.investigation_reason_id}
              options={options?.investigation_reasons}
              onChange={(v) => updateFilter("investigation_reason_id", v)}
              placeholder="Все причины"
            />
            <FilterSearchField
              allowEmpty
              label="№ и дата документа об исследовании"
              field="research_document"
              options={options?.research_documents}
              placeholder="Все документы"
            />
          </div>{" "}
        </>
      )}
    </>
  );
};
