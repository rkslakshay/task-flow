import { addDaysKey, lastNDays, weekStartKey } from "./dates";
import type { Habit, HabitLog } from "./types";

export type HabitStats = { current: number; longest: number; total: number; consistency: number; thisWeek: number; unit: "days" | "weeks" };

const dateSet = (logs: HabitLog[], habitId: string) => new Set(logs.filter((l) => l.habitId === habitId).map((l) => l.date));

/**
 * Daily: consecutive completed days. Today being unfinished does not break the
 * streak, since the day is not over.
 * Weekly: consecutive weeks meeting the target; the current week counts once met
 * and never breaks the streak while in progress.
 */
export function habitStats(habit: Pick<Habit, "id" | "frequency" | "weeklyTarget" | "createdAt">, logs: HabitLog[], today: string, weekStart: number): HabitStats {
  const dates = dateSet(logs, habit.id);
  const total = dates.size;
  const createdKey = habit.createdAt.slice(0, 10);
  const earliest = [...dates].sort()[0];
  const startKey = earliest && earliest < createdKey ? earliest : createdKey;

  const currentWeek = weekStartKey(today, weekStart);
  const countWeek = (start: string) => Array.from({ length: 7 }, (_, i) => addDaysKey(start, i)).filter((d) => dates.has(d)).length;
  const thisWeek = countWeek(currentWeek);

  if (habit.frequency === "weekly") {
    const target = Math.max(1, habit.weeklyTarget);
    let current = thisWeek >= target ? 1 : 0;
    let w = addDaysKey(currentWeek, -7);
    while (countWeek(w) >= target) {
      current++;
      w = addDaysKey(w, -7);
    }
    let longest = 0;
    let run = 0;
    const firstWeek = weekStartKey(startKey, weekStart);
    const weeks: string[] = [];
    for (let k = firstWeek; k <= currentWeek; k = addDaysKey(k, 7)) weeks.push(k);
    for (const k of weeks) {
      run = countWeek(k) >= target ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    const recent = weeks.slice(-4);
    const consistency = recent.length ? recent.reduce((s, k) => s + Math.min(1, countWeek(k) / target), 0) / recent.length : 0;
    return { current, longest, total, consistency, thisWeek, unit: "weeks" };
  }

  let current = 0;
  let cursor = dates.has(today) ? today : addDaysKey(today, -1);
  while (dates.has(cursor)) {
    current++;
    cursor = addDaysKey(cursor, -1);
  }
  let longest = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of [...dates].sort()) {
    run = prev && addDaysKey(prev, 1) === d ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  // Only count days the habit existed, so a new habit is not penalised.
  const window = lastNDays(30, today).filter((d) => d >= startKey);
  const consistency = window.length ? window.filter((d) => dates.has(d)).length / window.length : 0;
  return { current, longest, total, consistency, thisWeek, unit: "days" };
}

/** Is the habit still expected to be done today? Used by reminders and the dashboard. */
export function habitDueToday(habit: Pick<Habit, "id" | "frequency" | "weeklyTarget" | "archivedAt">, logs: HabitLog[], today: string, weekStart: number) {
  if (habit.archivedAt) return false;
  const dates = dateSet(logs, habit.id);
  if (dates.has(today)) return false;
  if (habit.frequency === "daily") return true;
  const start = weekStartKey(today, weekStart);
  const done = Array.from({ length: 7 }, (_, i) => addDaysKey(start, i)).filter((d) => dates.has(d)).length;
  return done < habit.weeklyTarget;
}
