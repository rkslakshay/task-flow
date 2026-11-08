import { TZDate } from "@date-fns/tz";
import { addDays, differenceInCalendarDays, format, isValid } from "date-fns";
import type { Task } from "./types";

/**
 * All wall-clock maths goes through TZDate in the user's configured timezone, so
 * "today" and "6 PM" follow the Timezone setting rather than the device clock.
 * date-fns functions keep the zone of the TZDate they are given.
 */
let zone = "UTC";

export function setZone(next: string) {
  if (next !== zone && isValidZone(next)) {
    zone = next;
    dayCache.clear();
  }
}

/** Timezone formatting is slow and lists call it thousands of times, so results are kept per minute. */
const dayCache = new Map<number, string>();
export const getZone = () => zone;

export function isValidZone(z: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: z });
    return true;
  } catch {
    return false;
  }
}

export const browserZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

export const now = () => new TZDate(Date.now(), zone);
export const at = (v: string | number | Date) => new TZDate(new Date(v).getTime(), zone);

export const dayKey = (d: Date | string | number) => {
  const minute = Math.floor(new Date(d).getTime() / 60000);
  let key = dayCache.get(minute);
  if (key === undefined) {
    if (dayCache.size > 50000) dayCache.clear();
    key = format(at(d), "yyyy-MM-dd");
    dayCache.set(minute, key);
  }
  return key;
};
export const todayKey = () => dayKey(Date.now());

/** Midnight at the start of a calendar day in the active zone. */
export function fromKey(key: string, hours = 0, minutes = 0) {
  const [y, m, d] = key.split("-").map(Number);
  return new TZDate(y, m - 1, d, hours, minutes, 0, 0, zone);
}

/**
 * Wall-clock time on a day in the active zone, as a canonical UTC string. Stored
 * timestamps must always be UTC: TZDate#toISOString returns an offset form, which
 * would silently break string sorting and date slicing.
 */
export const isoAt = (key: string, hours = 0, minutes = 0) => new Date(fromKey(key, hours, minutes).getTime()).toISOString();

export const addDaysKey = (key: string, n: number) => {
  // Calendar arithmetic in UTC is DST-proof.
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

export const diffDaysKey = (a: string, b: string) =>
  Math.round((Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86400000);

/** All-day dates are stored as "<day>T00:00:00.000Z" so they never shift with timezone. */
export const allDayIso = (key: string) => `${key}T00:00:00.000Z`;

export function taskDayOf(iso: string | null, timed: boolean): string | null {
  if (!iso) return null;
  return timed ? dayKey(iso) : iso.slice(0, 10);
}
export const dueDay = (t: Pick<Task, "dueAt" | "timed">) => taskDayOf(t.dueAt, t.timed);
export const startDay = (t: Pick<Task, "startAt" | "timed">) => taskDayOf(t.startAt, t.timed);
/** The day a task sits on in the calendar: its scheduled start, otherwise its deadline. */
export const anchorDay = (t: Pick<Task, "startAt" | "dueAt" | "timed">) => startDay(t) ?? dueDay(t);

export function isOverdue(t: Pick<Task, "dueAt" | "timed" | "status">, ref = Date.now()) {
  if (!t.dueAt || t.status === "done") return false;
  if (t.timed) return Date.parse(t.dueAt) < ref;
  return t.dueAt.slice(0, 10) < dayKey(ref);
}

export function formatDue(t: Pick<Task, "dueAt" | "timed">): string {
  if (!t.dueAt) return "";
  const key = dueDay(t)!;
  const diff = diffDaysKey(key, todayKey());
  let label: string;
  if (diff === 0) label = "Today";
  else if (diff === 1) label = "Tomorrow";
  else if (diff === -1) label = "Yesterday";
  else if (diff > 1 && diff < 7) label = format(fromKey(key), "EEEE");
  else if (key.slice(0, 4) === todayKey().slice(0, 4)) label = format(fromKey(key), "MMM d");
  else label = format(fromKey(key), "MMM d, yyyy");
  return t.timed ? `${label}, ${format(at(t.dueAt), "h:mm a")}` : label;
}

export const formatMinutes = (m: number) => {
  const rounded = Math.round(m);
  if (rounded < 60) return `${rounded}m`;
  const h = Math.floor(rounded / 60);
  const r = rounded % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
};

export const lastNDays = (n: number, end = todayKey()) => Array.from({ length: n }, (_, i) => addDaysKey(end, i - n + 1));

/** The first day of the week containing `key`. */
export function weekStartKey(key: string, weekStart: number) {
  const dow = new Date(key + "T00:00:00Z").getUTCDay();
  return addDaysKey(key, -((dow - weekStart + 7) % 7));
}

export const safeDate = (v: string | null | undefined) => {
  if (!v) return null;
  const d = new Date(v);
  return isValid(d) ? d : null;
};

/** Value for <input type="date"> / <input type="time"> from a stored task timestamp. */
export const inputDate = (iso: string | null, timed: boolean) => taskDayOf(iso, timed) ?? "";
export const inputTime = (iso: string | null, timed: boolean) => (iso && timed ? format(at(iso), "HH:mm") : "");

export function combine(date: string, time: string): string | null {
  if (!date) return null;
  if (!time) return allDayIso(date);
  const [h, m] = time.split(":").map(Number);
  return isoAt(date, h, m);
}

export { addDays, differenceInCalendarDays, format };
