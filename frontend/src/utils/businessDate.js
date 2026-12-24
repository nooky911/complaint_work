const businessDateFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Yekaterinburg",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function getBusinessDate(now = new Date()) {
  return businessDateFormat.format(now);
}

export function nextBusinessDate(day = getBusinessDate()) {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export function calendarDaysBetween(from, to) {
  const isoDay = /^\d{4}-\d{2}-\d{2}$/;
  if (!isoDay.test(from) || !isoDay.test(to)) return 0;
  const difference = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  return Number.isFinite(difference) ? difference : 0;
}
