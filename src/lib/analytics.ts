import { addDaysKey, at, dayKey, format, fromKey, isOverdue, lastNDays, weekStartKey } from "./dates";
import { habitStats } from "./habits";
import type { AppData, FocusSession, Task } from "./types";

/** Everything here is computed from the user's real records; there is no sample data. */

const countable = (tasks: Task[]) => tasks.filter((t) => !t.parentId);
const completedKey = (t: Task) => (t.completedAt ? dayKey(t.completedAt) : null);

export function completionsByDay(tasks: Task[]) {
  const map = new Map<string, number>();
  for (const t of countable(tasks)) {
    const k = completedKey(t);
    if (k) map.set(k, (map.get(k) ?? 0) + 1);
  }
  return map;
}

export function dailyCompletion(tasks: Task[], today: string, days = 14) {
  const map = completionsByDay(tasks);
  const created = new Map<string, number>();
  for (const t of countable(tasks)) {
    const k = dayKey(t.createdAt);
    created.set(k, (created.get(k) ?? 0) + 1);
  }
  return lastNDays(days, today).map((date) => ({
    date,
    label: format(fromKey(date), days <= 7 ? "EEE" : "MMM d"),
    completed: map.get(date) ?? 0,
    created: created.get(date) ?? 0,
  }));
}

export function weeklyTrend(tasks: Task[], today: string, weekStart: number, weeks = 12) {
  const map = completionsByDay(tasks);
  const current = weekStartKey(today, weekStart);
  return Array.from({ length: weeks }, (_, i) => {
    const start = addDaysKey(current, (i - weeks + 1) * 7);
    let completed = 0;
    for (let d = 0; d < 7; d++) completed += map.get(addDaysKey(start, d)) ?? 0;
    return { week: start, label: format(fromKey(start), "MMM d"), completed };
  });
}

export function monthlyTrend(tasks: Task[], today: string, months = 12) {
  const map = completionsByDay(tasks);
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: months }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (months - 1 - i), 1));
    const prefix = d.toISOString().slice(0, 7);
    let completed = 0;
    for (const [k, v] of map) if (k.startsWith(prefix)) completed += v;
    return { month: prefix, label: format(fromKey(prefix + "-01"), "MMM"), completed };
  });
}

/** Consecutive days with at least one completed task; an empty today does not end the streak yet. */
export function productivityStreak(tasks: Task[], today: string) {
  const map = completionsByDay(tasks);
  let current = 0;
  let cursor = map.has(today) ? today : addDaysKey(today, -1);
  while (map.has(cursor)) {
    current++;
    cursor = addDaysKey(cursor, -1);
  }
  let longest = 0;
  let run = 0;
  let prev: string | null = null;
  for (const k of [...map.keys()].sort()) {
    run = prev && addDaysKey(prev, 1) === k ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = k;
  }
  return { current, longest };
}

export function priorityDistribution(tasks: Task[]) {
  const open = countable(tasks).filter((t) => t.status !== "done" && !t.archivedAt);
  return [4, 3, 2, 1, 0].map((p) => ({ priority: p, count: open.filter((t) => t.priority === p).length }));
}

export const overdueTasks = (tasks: Task[], refNow = Date.now()) => countable(tasks).filter((t) => !t.archivedAt && isOverdue(t, refNow));

export function focusByDay(sessions: FocusSession[], today: string, days = 14) {
  const map = new Map<string, number>();
  for (const s of sessions) {
    const k = dayKey(s.startedAt);
    map.set(k, (map.get(k) ?? 0) + s.actualSeconds);
  }
  return lastNDays(days, today).map((date) => ({
    date,
    label: format(fromKey(date), days <= 7 ? "EEE" : "MMM d"),
    minutes: Math.round((map.get(date) ?? 0) / 60),
  }));
}

export function focusStats(sessions: FocusSession[], today: string) {
  const onDay = sessions.filter((s) => dayKey(s.startedAt) === today);
  const week = new Set(lastNDays(7, today));
  const inWeek = sessions.filter((s) => week.has(dayKey(s.startedAt)));
  const totalSeconds = sessions.reduce((a, s) => a + s.actualSeconds, 0);
  return {
    todayMinutes: Math.round(onDay.reduce((a, s) => a + s.actualSeconds, 0) / 60),
    todaySessions: onDay.filter((s) => s.completed).length,
    weekMinutes: Math.round(inWeek.reduce((a, s) => a + s.actualSeconds, 0) / 60),
    totalMinutes: Math.round(totalSeconds / 60),
    completedSessions: sessions.filter((s) => s.completed).length,
  };
}

export function habitConsistency(d: Pick<AppData, "habits" | "habitLogs">, today: string, weekStart: number) {
  return d.habits
    .filter((h) => !h.archivedAt)
    .map((h) => {
      const s = habitStats(h, d.habitLogs, today, weekStart);
      return { id: h.id, name: h.name, color: h.color, consistency: Math.round(s.consistency * 100), current: s.current, unit: s.unit };
    });
}

export function projectProgress(project: { id: string }, tasks: Task[]) {
  const own = countable(tasks).filter((t) => t.projectId === project.id && !t.archivedAt);
  const done = own.filter((t) => t.status === "done").length;
  return { total: own.length, done, percent: own.length ? Math.round((done / own.length) * 100) : 0 };
}

export function projectProgressAll(d: Pick<AppData, "projects" | "tasks">) {
  return d.projects
    .filter((p) => !p.archivedAt)
    .map((p) => ({ id: p.id, name: p.name, color: p.color, ...projectProgress(p, d.tasks) }));
}

/** On-time rate and estimate accuracy over all completed tasks that recorded them. */
export function qualityStats(tasks: Task[]) {
  const done = countable(tasks).filter((t) => t.completedAt);
  const dated = done.filter((t) => t.dueAt);
  const onTime = dated.filter((t) => {
    if (t.timed) return Date.parse(t.completedAt!) <= Date.parse(t.dueAt!);
    return dayKey(t.completedAt!) <= t.dueAt!.slice(0, 10);
  });
  const timed = done.filter((t) => t.estimateMinutes && t.actualMinutes);
  const est = timed.reduce((s, t) => s + t.estimateMinutes!, 0);
  const act = timed.reduce((s, t) => s + t.actualMinutes!, 0);
  return {
    onTimeRate: dated.length ? Math.round((onTime.length / dated.length) * 100) : null,
    estimateRatio: est ? act / est : null,
    estimateSamples: timed.length,
  };
}

/** Which hour of the day tasks are finished most often. */
export function bestHour(tasks: Task[]) {
  const counts = new Array(24).fill(0) as number[];
  let total = 0;
  for (const t of countable(tasks)) {
    if (t.completedAt) {
      counts[at(t.completedAt).getHours()]++;
      total++;
    }
  }
  if (total < 5) return null;
  return counts.indexOf(Math.max(...counts));
}

export function goalProgress(g: { milestones: { doneAt: string | null }[]; projectIds: string[] }, tasks: Task[]) {
  const linked = countable(tasks).filter((t) => t.projectId && g.projectIds.includes(t.projectId) && !t.archivedAt);
  const total = g.milestones.length + linked.length;
  const done = g.milestones.filter((m) => m.doneAt).length + linked.filter((t) => t.status === "done").length;
  return { total, done, percent: total ? Math.round((done / total) * 100) : 0 };
}
