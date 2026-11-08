import { addDaysKey, allDayIso, at, dayKey, format, isoAt } from "./dates";
import { newTask } from "./commands";
import type { Recurrence, Task } from "./types";

function addMonthsClamped(key: string, months: number) {
  const [y, m, d] = key.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}

/** The next calendar day after `fromKeyDay` on which the recurrence fires. */
export function nextDay(rec: Recurrence, from: string): string {
  const interval = Math.max(1, rec.interval || 1);
  switch (rec.freq) {
    case "daily":
      return addDaysKey(from, interval);
    case "monthly":
      return addMonthsClamped(from, interval);
    case "yearly":
      return addMonthsClamped(from, 12 * interval);
    case "weekly": {
      const days = [...new Set(rec.weekdays ?? [])].sort((a, b) => a - b);
      if (!days.length) return addDaysKey(from, 7 * interval);
      const dow = new Date(from + "T00:00:00Z").getUTCDay();
      const later = days.find((d) => d > dow);
      if (later !== undefined) return addDaysKey(from, later - dow);
      // Wrap to the first listed weekday, skipping (interval - 1) whole weeks.
      return addDaysKey(from, 7 - dow + days[0] + 7 * (interval - 1));
    }
  }
}

/** Fresh copy of a recurring task for its next occurrence, or null if the series has ended. */
export function nextOccurrence(task: Task, newId: () => string, nowIso: string): Task | null {
  if (!task.recurrence) return null;
  const anchorIso = task.dueAt ?? task.startAt;
  if (!anchorIso) return null;
  const anchorKey = task.timed ? dayKey(anchorIso) : anchorIso.slice(0, 10);
  let nextKey = nextDay(task.recurrence, anchorKey);
  // Finishing late must not create a next occurrence that is itself already overdue.
  const today = dayKey(nowIso);
  for (let guard = 0; nextKey < today && guard < 4000; guard++) nextKey = nextDay(task.recurrence, nextKey);
  if (task.recurrence.until && nextKey > task.recurrence.until.slice(0, 10)) return null;
  const shift = (iso: string | null): string | null => {
    if (!iso) return null;
    const own = task.timed ? dayKey(iso) : iso.slice(0, 10);
    const offset = Math.round((Date.parse(own + "T00:00:00Z") - Date.parse(anchorKey + "T00:00:00Z")) / 86400000);
    const target = addDaysKey(nextKey, offset);
    if (!task.timed) return allDayIso(target);
    const clock = at(iso);
    return isoAt(target, Number(format(clock, "H")), Number(format(clock, "m")));
  };
  return newTask({
    ...task,
    id: newId(),
    createdAt: nowIso,
    updatedAt: nowIso,
    status: "todo",
    completedAt: null,
    archivedAt: null,
    actualMinutes: null,
    startAt: shift(task.startAt),
    dueAt: shift(task.dueAt),
    checklist: task.checklist.map((c) => ({ ...c, id: newId(), done: false })),
  });
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function describeRecurrence(r: Recurrence | null | undefined): string {
  if (!r) return "Does not repeat";
  const unit = { daily: "day", weekly: "week", monthly: "month", yearly: "year" }[r.freq];
  let base = r.interval > 1 ? `Every ${r.interval} ${unit}s` : `Every ${unit}`;
  if (r.freq === "weekly" && r.weekdays?.length) {
    const sorted = [...r.weekdays].sort((a, b) => a - b);
    if (sorted.join() === "1,2,3,4,5") base = r.interval > 1 ? `${base} on weekdays` : "Every weekday";
    else base = `${r.interval > 1 ? base + " on" : "Every"} ${sorted.map((d) => WEEKDAY_SHORT[d]).join(", ")}`;
  }
  return base;
}
