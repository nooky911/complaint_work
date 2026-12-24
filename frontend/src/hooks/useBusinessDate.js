import { useSyncExternalStore } from "react";
import { getBusinessDate } from "../utils/businessDate";

const businessTimeFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Yekaterinburg",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

// Один таймер на все календари, строки списка и карточки.
const listeners = new Set();
let timer;

function scheduleMidnight() {
  window.clearTimeout(timer);
  const now = new Date();
  const [hour, minute, second] = businessTimeFormat.format(now).split(":").map(Number);
  const secondsToday = hour * 3600 + minute * 60 + second;
  timer = window.setTimeout(
    refresh,
    (86_400 - secondsToday) * 1000 - now.getMilliseconds(),
  );
}

function refresh() {
  scheduleMidnight();
  for (const listener of listeners) listener();
}

function subscribe(listener) {
  listeners.add(listener);
  if (listeners.size === 1) {
    scheduleMidnight();
    document.addEventListener("visibilitychange", refresh);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    }
  };
}

export function useBusinessDate() {
  return useSyncExternalStore(subscribe, getBusinessDate, getBusinessDate);
}
