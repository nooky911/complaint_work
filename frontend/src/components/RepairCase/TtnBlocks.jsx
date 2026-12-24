import { Truck, ArrowRight, ArrowLeft, RefreshCw } from "lucide-react";
import { BLOCK_TITLES, DOCUMENT_LABELS, REPAIR_FIELDS_LABELS } from "../../constants/labels";
import { ColorBlock } from "../shared/ColorBlock";
import { formatDate } from "../../utils/formatters";
import { WaybillDocumentField } from "../../types/waybill";
import { BaseCompactFiles } from "./BaseCompactFiles";
import {
  DataField,
  EditableField,
  DatePickerField,
  SelectField,
} from "../inputs/index.jsx";

const waybillBlocks = [
  { field: "ttn_replacement", Icon: RefreshCw, color: "blue" },
  { field: "ttn_from_rc", Icon: Truck, color: "green" },
  {
    field: "ttn_to_supplier",
    Icon: ArrowRight,
    color: "orange",
    providerField: "to_supplier_provider",
  },
  {
    field: "ttn_from_supplier",
    Icon: ArrowLeft,
    color: "purple",
    providerField: "from_supplier_provider",
  },
];

export function TtnBlocks({
  isEditing,
  showError = false,
  ttnData,
  updateField,
  references,
  caseId,
  onFilesUploaded,
  visibleFields = Object.values(WaybillDocumentField),
  dateDisclaimer,
  joinedHeader = false,
}) {
  const waybill = ttnData?.waybill_doc;

  return (
    <div className="space-y-3">
      {waybillBlocks.map(({ field, Icon, color, providerField }) => {
        if (!visibleFields.includes(field)) return null;

        const numberLabel = REPAIR_FIELDS_LABELS[field + "_number"];
        const dateField = field + "_date";
        const dateLabel =
          field === "ttn_to_supplier"
            ? DOCUMENT_LABELS.shipmentDate
            : REPAIR_FIELDS_LABELS[dateField];
        const providerIdField = providerField && providerField + "_id";
        const providerLabel = REPAIR_FIELDS_LABELS[field + "_provider"];
        const getProviderOptions = () =>
          field === "ttn_from_supplier"
            ? references?.shipping_providers?.slice(0, 5)
            : references?.shipping_providers;

        return (
          <ColorBlock
            key={field}
            joinedHeader={joinedHeader}
            blockTitle={BLOCK_TITLES[field]}
            blockIcon={<Icon className="h-4 w-4" />}
            blockColor={color}
          >
            {field === "ttn_from_rc" && dateDisclaimer && (
              <p className="mb-3 text-sm font-bold text-red-600">
                {dateDisclaimer}
              </p>
            )}
            <div className={providerField ? "grid grid-cols-3 gap-4" : "grid grid-cols-2 gap-4"}>
              {isEditing ? (
                <>
                  <EditableField
                    label={numberLabel}
                    value={waybill?.[field]}
                    isEditing={true}
                    onChange={(value) => updateField(field, value)}
                  />
                  <DatePickerField
                    showError={showError}
                    label={dateLabel}
                    value={waybill?.[dateField]}
                    isEditing={true}
                    allowFuture={true}
                    onChange={(value) => updateField(dateField, value)}
                  />
                  {providerField && (
                    <SelectField
                      label={providerLabel}
                      value={waybill?.[providerIdField]}
                      options={getProviderOptions()}
                      isEditing={true}
                      onChange={(value) => updateField(providerIdField, value)}
                    />
                  )}
                </>
              ) : (
                <>
                  <DataField
                    label={numberLabel}
                    value={waybill?.[field] || "—"}
                  />
                  <DataField
                    label={dateLabel}
                    value={formatDate(waybill?.[dateField]) || "—"}
                  />
                  {providerField && (
                    <DataField
                      label={providerLabel}
                      value={
                        waybill?.[providerField]?.name ||
                        (waybill?.[providerIdField] &&
                          getProviderOptions()?.find(
                            (provider) => provider.id === waybill[providerIdField],
                          )?.name) ||
                        "—"
                      }
                    />
                  )}
                </>
              )}
            </div>

            {caseId && (
              <div className="-mt-1">
                <BaseCompactFiles
                  category="waybill"
                  caseId={caseId}
                  isEditing={isEditing}
                  relatedField={WaybillDocumentField[field]}
                  onFilesUploaded={onFilesUploaded}
                />
              </div>
            )}
          </ColorBlock>
        );
      })}
    </div>
  );
}
