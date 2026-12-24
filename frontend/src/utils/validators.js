import { EMPTY_FILTER_VALUE } from "../constants/filters";
import { DATE_MASK, formatToDB, normalizeDateForInput } from "./formatters.js";
import { getBusinessDate } from "./businessDate.js";

export const EQUIPMENT_NAME_SPACE_ERROR =
  'В наименовании оборудования используйте "_" вместо пробелов';
export const hasEquipmentNameSpaces = (name) => /\s/.test(name || "");

export const MANUFACTURE_DATE_FIELDS = [
  "component_manufacture_date_old",
  "element_manufacture_date_old",
  "component_manufacture_date_new",
  "element_manufacture_date_new",
];

export const MANUFACTURE_DATE_ERROR =
  "Дата изготовления не должна содержать буквы";

export const isValidManufactureDate = (value) =>
  value == null || !/\p{L}/u.test(String(value));

export const isValidDate = (dateValue, checkFuture = true, today = null) => {
  if (!dateValue || dateValue === DATE_MASK) return true;
  let day;
  if (dateValue instanceof Date) {
    if (Number.isNaN(dateValue.getTime())) return false;
    day = getBusinessDate(dateValue);
  } else {
    if (typeof dateValue !== "string") return false;
    if (dateValue.trim() === "") return true;
    day = formatToDB(dateValue);
    if (!day || day < "2000-01-01") return false;
  }
  return !checkFuture || day <= (today ?? getBusinessDate());
};

export const validateFilterDates = (filters, dateFields) => {
  return dateFields.some((field) => {
    const val = filters[field];

    if (!val || val === DATE_MASK) return false;

    if (Array.isArray(val)) {
      if (val.length === 0) return false;
      return val.some(
        (dateItem) =>
          dateItem !== EMPTY_FILTER_VALUE && !isValidDate(dateItem, false),
      );
    }

    return !isValidDate(val, false);
  });
};

export const isDateNotEarlierThan = (dateValue, baseDate) => {
  if (!dateValue || !baseDate) return true;

  const toDate = (value) => {
    if (value instanceof Date) return value;
    const normalized = normalizeDateForInput(value);
    const [day, month, year] = normalized.split(".").map(Number);
    return new Date(year, month - 1, day);
  };
  const date = toDate(dateValue);
  const base = toDate(baseDate);

  if (isNaN(date.getTime()) || isNaN(base.getTime())) return true;

  return date >= base;
};
