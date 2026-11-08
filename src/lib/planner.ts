import { addDaysKey, anchorDay, at, dueDay, format, isoAt, isOverdue, startDay } from "./dates";
import type { Settings, Task } from "./types";

/** Deterministic day planner. Only ever produces suggestions; callers apply them after user approval. */

export type Reason = string;
export type ScoredTask = { task: Task; score: number; reasons: Reason[]; minutes: number };
export type PlanSlot = { taskId: string; title: string; startMin: number; endMin: number; fixed: boolean; reasons: Reason[]; priority: number };

export type DayPlan = {
  day: string;
  slots: PlanSlot[];
  unplanned: ScoredTask[];
  plannedMinutes: number;
  fixedMinutes: number;
  capacityMinutes: number;
  demandMinutes: number;
  overloaded: boolean;
  overloadMinutes: number;
  /** It is already past the end of working hours on this day, so nothing can fit. */
  afterHours: boolean;
};

export const openTasks = (tasks: Task[]) => tasks.filter((t) => t.status !== "done" && !t.archivedAt && !t.parentId);

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

export const minutesOf = (t: Task, settings: Pick<Settings, "defaultEstimateMinutes">) => t.estimateMinutes || settings.defaultEstimateMinutes;

/**
 * Higher means do it sooner. Deadlines dominate near the due date; priority
 * breaks ties further out; overdue work always floats to the top with priority
 * still ordering it, and short tasks win narrowly when otherwise equal.
 */
export function scoreTask(t: Task, day: string, settings: Pick<Settings, "defaultEstimateMinutes">, refNow = Date.now()): ScoredTask {
  const reasons: Reason[] = [];
  let score = t.priority * 15;
  if (t.priority >= 3) reasons.push(t.priority === 4 ? "Urgent priority" : "High priority");
  const due = dueDay(t);
  if (due) {
    if (isOverdue(t, refNow) && due <= day) {
      const late = Math.max(1, Math.round((Date.parse(day + "T00:00:00Z") - Date.parse(due + "T00:00:00Z")) / 86400000));
      score += 70 + Math.min(late, 14);
      reasons.push(due === day ? "Overdue today" : `Overdue by ${late} day${late > 1 ? "s" : ""}`);
    } else {
      const days = Math.round((Date.parse(due + "T00:00:00Z") - Date.parse(day + "T00:00:00Z")) / 86400000);
      if (days <= 0) {
        score += 60;
        reasons.push("Due today");
      } else if (days === 1) {
        score += 40;
        reasons.push("Due tomorrow");
      } else if (days <= 3) {
        score += 25;
        reasons.push(`Due in ${days} days`);
      } else if (days <= 7) {
        score += 10;
        reasons.push("Due this week");
      }
    }
  }
  if (t.status === "in_progress" || t.status === "in_review") {
    score += 8;
    reasons.push("Already in progress");
  }
  const minutes = minutesOf(t, settings);
  if (minutes <= 15) score += 2;
  return { task: t, score, reasons, minutes };
}

export function planDay(args: { tasks: Task[]; day: string; settings: Pick<Settings, "workStart" | "workEnd" | "dayCapacityMinutes" | "defaultEstimateMinutes">; nowMs?: number; todayKey?: string }): DayPlan {
  const { tasks, day, settings } = args;
  const refNow = args.nowMs ?? Date.now();
  const open = openTasks(tasks);
  const workStart = toMin(settings.workStart);
  const workEnd = Math.max(toMin(settings.workEnd), workStart + 30);
  const isToday = (args.todayKey ?? format(at(refNow), "yyyy-MM-dd")) === day;

  // Timed tasks already on this day are fixed appointments the plan must work around.
  const fixed = open
    .filter((t) => t.timed && t.startAt && startDay(t) === day)
    .map((t): PlanSlot => {
      const start = at(t.startAt!);
      const startMin = start.getHours() * 60 + start.getMinutes();
      return { taskId: t.id, title: t.title, startMin, endMin: startMin + minutesOf(t, settings), fixed: true, reasons: ["Already scheduled"], priority: t.priority };
    })
    .sort((a, b) => a.startMin - b.startMin);
  const fixedIds = new Set(fixed.map((s) => s.taskId));

  // Candidates: overdue, due on or soon after this day, starting today, or high-priority undated work.
  const candidates = open
    .filter((t) => !fixedIds.has(t.id))
    .filter((t) => {
      const a = anchorDay(t);
      if (a && a > day) {
        const due = dueDay(t);
        if (!due) return false;
        return due <= addDaysKey(day, 3);
      }
      if (!a) return t.priority >= 2 || t.status === "in_progress";
      return true;
    })
    .map((t) => scoreTask(t, day, settings, refNow))
    .sort((a, b) => b.score - a.score || a.minutes - b.minutes || a.task.createdAt.localeCompare(b.task.createdAt));

  const nowLocal = at(refNow);
  let cursor = workStart;
  if (isToday) cursor = Math.max(workStart, Math.ceil((nowLocal.getHours() * 60 + nowLocal.getMinutes()) / 5) * 5);

  // Free gaps between fixed appointments.
  const gaps: { start: number; end: number }[] = [];
  let g = cursor;
  for (const f of fixed) {
    if (f.startMin > g) gaps.push({ start: g, end: Math.min(f.startMin, workEnd) });
    g = Math.max(g, f.endMin);
  }
  if (g < workEnd) gaps.push({ start: g, end: workEnd });

  const fixedMinutes = fixed.reduce((s, f) => s + (f.endMin - f.startMin), 0);
  const slots: PlanSlot[] = [...fixed];
  const unplanned: ScoredTask[] = [];
  let budget = Math.max(0, settings.dayCapacityMinutes - fixedMinutes);
  let plannedMinutes = 0;

  for (const c of candidates) {
    const gap = gaps.find((x) => x.end - x.start >= c.minutes);
    if (!gap || c.minutes > budget) {
      unplanned.push(c);
      continue;
    }
    slots.push({ taskId: c.task.id, title: c.task.title, startMin: gap.start, endMin: gap.start + c.minutes, fixed: false, reasons: c.reasons, priority: c.task.priority });
    gap.start += c.minutes + 5; // a short breather between tasks
    budget -= c.minutes;
    plannedMinutes += c.minutes;
  }
  slots.sort((a, b) => a.startMin - b.startMin);

  // "Demand" counts only what truly belongs to this day, so far-future work cannot flag overload.
  const mustDo = unplanned.filter((u) => {
    const d = dueDay(u.task);
    return d !== null && d <= day;
  });
  const afterHours = isToday && cursor >= workEnd;
  // Running out of day is not the same as having too much work, so it is reported separately.
  const overloadMinutes = afterHours ? 0 : mustDo.reduce((s, u) => s + u.minutes, 0);
  const demandMinutes = fixedMinutes + plannedMinutes + mustDo.reduce((s, u) => s + u.minutes, 0);

  return {
    day,
    slots,
    unplanned,
    plannedMinutes,
    fixedMinutes,
    capacityMinutes: settings.dayCapacityMinutes,
    demandMinutes,
    overloaded: overloadMinutes > 0,
    overloadMinutes,
    afterHours,
  };
}

export type DayLoad = { day: string; minutes: number; count: number; capacity: number; overloaded: boolean };

/** Workload committed to each of the next `days` days: overdue work piles onto today. */
export function forecast(tasks: Task[], today: string, days: number, settings: Pick<Settings, "dayCapacityMinutes" | "defaultEstimateMinutes">): DayLoad[] {
  const open = openTasks(tasks);
  return Array.from({ length: days }, (_, i) => {
    const day = addDaysKey(today, i);
    const onDay = open.filter((t) => {
      const a = anchorDay(t);
      if (!a) return false;
      return i === 0 ? a <= day : a === day;
    });
    const minutes = onDay.reduce((s, t) => s + minutesOf(t, settings), 0);
    return { day, minutes, count: onDay.length, capacity: settings.dayCapacityMinutes, overloaded: minutes > settings.dayCapacityMinutes };
  });
}

export const slotToIso = (day: string, startMin: number) => isoAt(day, Math.floor(startMin / 60), startMin % 60);
export const formatSlot = (min: number) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 || h === 24 ? "AM" : "PM"}`;
};
