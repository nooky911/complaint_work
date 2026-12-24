import { DOCUMENT_LABELS, REPAIR_FIELDS_LABELS, SHARED_LABELS, STOCK_FIELDS_LABELS } from "./labels";
export const STOCK_DOCUMENT_TYPES = [
  {
    key: "receipts",
    title: "Приходные ордера",
    description: "Отгрузка оборудования от Поставщиков",
  },
  {
    key: "inplant",
    title: "Внутризаводские накладные",
    description: "Отгрузка оборудования из РЦ на завод",
  },
  {
    key: "outbound",
    title: "Накладные на сторону",
    description: "Отгрузка оборудования Поставщикам",
  },
];

export const STOCK_DOCUMENT_COLUMNS = {
  receipts: [
    { key: "number", title: "№" },
    { key: "accompanying_number", title: "№ сопр. док-та" },
    { key: "accompanying_date", title: "Дата сопр. док-та", format: "date" },
    { key: "supplier", title: REPAIR_FIELDS_LABELS.supplier },
    { key: "warehouse", title: "Склад получатель" },
    {
      key: "accounting_date",
      title: "Дата проведения по учёту",
      format: "date",
    },
    { key: "created_at", title: STOCK_FIELDS_LABELS.createdAt, format: "datetime" },
    { key: "created_by", title: STOCK_FIELDS_LABELS.creator },
    { key: "updated_at", title: STOCK_FIELDS_LABELS.changedAt, format: "date" },
    { key: "note", title: REPAIR_FIELDS_LABELS.note },
  ],
  inplant: [
    { key: "document_date", title: STOCK_FIELDS_LABELS.date, format: "date" },
    { key: "number", title: "№" },
    { key: "status", title: STOCK_FIELDS_LABELS.status },
    { key: "warehouse", title: STOCK_FIELDS_LABELS.senderWarehouse },
    { key: "issued_by", title: "Выдал" },
    { key: "recipient", title: STOCK_FIELDS_LABELS.recipient },
    { key: "accepted_by", title: "Принял работник" },
    { key: "note", title: REPAIR_FIELDS_LABELS.note },
  ],
  outbound: [
    { key: "document_date", title: STOCK_FIELDS_LABELS.date, format: "date" },
    { key: "number", title: "№" },
    { key: "status", title: STOCK_FIELDS_LABELS.status },
    { key: "warehouse", title: STOCK_FIELDS_LABELS.senderWarehouse },
    { key: "shipping_date", title: DOCUMENT_LABELS.shipmentDate, format: "date" },
    { key: "recipient", title: STOCK_FIELDS_LABELS.recipient },
    { key: "created_at", title: STOCK_FIELDS_LABELS.createdAt, format: "datetime" },
    { key: "created_by", title: STOCK_FIELDS_LABELS.creator },
    { key: "updated_at", title: STOCK_FIELDS_LABELS.changedAt, format: "date" },
    { key: "updated_by", title: "Изменил" },
  ],
};

export const STOCK_ITEM_COLUMNS = {
  receipts: [
    { key: "position", title: "№ п/п" },
    { key: "card_number", title: "№" },
    { key: "nomenclature", title: SHARED_LABELS.equipment, filterable: true },
    { key: "document_quantity", title: "Кол-во (док)" },
    { key: "unit", title: STOCK_FIELDS_LABELS.unit },
    { key: "nominal_number", title: STOCK_FIELDS_LABELS.nominalNumber, filterable: true },
    { key: "quantity", title: "Кол-во (факт)" },
    { key: "depot_card", title: "№ складских карточек" },
    { key: "party_number", title: STOCK_FIELDS_LABELS.equipmentNumber, filterable: true },
  ],
  inplant: [
    { key: "nominal_number", title: STOCK_FIELDS_LABELS.nominalNumber, filterable: true },
    { key: "sender_card", title: "Карточка отправителя" },
    { key: "receiver_card", title: "Карточка получателя" },
    { key: "nomenclature", title: SHARED_LABELS.equipment, filterable: true },
    { key: "quantity", title: STOCK_FIELDS_LABELS.quantity },
    { key: "unit", title: STOCK_FIELDS_LABELS.unit },
    { key: "invoice_number", title: "№ накладной СУ", filterable: true },
    { key: "sender_warehouse", title: "Отправитель" },
    { key: "invoice_date", title: "Дата накладной СУ", format: "datetime" },
    { key: "sender_sign", title: "Обозначение отправителя" },
    { key: "item_note", title: REPAIR_FIELDS_LABELS.note },
    { key: "lot_movement_number", title: STOCK_FIELDS_LABELS.equipmentNumber, filterable: true },
    { key: "original_document_number", title: "№ документа партии", filterable: true },
  ],
  outbound: [
    { key: "card_number", title: "№" },
    { key: "nomenclature", title: SHARED_LABELS.equipment, filterable: true },
    { key: "nominal_number", title: STOCK_FIELDS_LABELS.nominalNumber, filterable: true },
    { key: "unit", title: STOCK_FIELDS_LABELS.unit },
    { key: "quantity", title: STOCK_FIELDS_LABELS.quantity },
    { key: "party_number", title: STOCK_FIELDS_LABELS.equipmentNumber, filterable: true },
    { key: "original_document_number", title: "№ документа", filterable: true },
    { key: "origin_document_date", title: "Дата документа", format: "date" },
  ],
};
