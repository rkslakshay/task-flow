import { beforeEach, describe, expect, it } from "vitest";
import { dailyCompletion, focusStats, goalProgress, monthlyTrend, overdueTasks, priorityDistribution, productivityStreak, projectProgress, qualityStats, weeklyTrend } from "@/lib/analytics";
import { breakdownGoal, respond, suggestPriority } from "@/lib/assistant";
import { applyCommand, commandSchema, newTask, type Command } from "@/lib/commands";
import { addDaysKey, allDayIso, dayKey, diffDaysKey, formatMinutes, isoAt, isOverdue, setZone, taskDayOf, weekStartKey } from "@/lib/dates";
import { habitDueToday, habitStats } from "@/lib/habits";
import { computeAlerts } from "@/lib/notifications";
import { forecast, formatSlot, planDay, scoreTask } from "@/lib/planner";
import { describeRecurrence, nextDay, nextOccurrence } from "@/lib/recurrence";
import { safeNextPath } from "@/lib/safe-next";
import { EMPTY_FILTERS, filterTasks, positionBetween, rescheduleTask, sortTasks, subtaskProgress } from "@/lib/task-utils";
import { DEFAULT_SETTINGS, type AppData, type Task } from "@/lib/types";

const T = (over: Partial<Task> = {}): Task => newTask({ id: `task-${Math.random().toString(36).slice(2, 12)}`, title: "T", createdAt: "2026-11-01T10:00:00.000Z", ...over });
const settings = { ...DEFAULT_SETTINGS, timezone: "UTC" };
const empty = (over: Partial<AppData> = {}): AppData => ({
  version: 0,
  user: { id: "u", email: "a@b.c", name: "A", settings, createdAt: "2026-01-01T00:00:00.000Z" },
  projects: [], categories: [], labels: [], tasks: [], habits: [], habitLogs: [], focusSessions: [], goals: [], notifications: [], activity: [],
  ...over,
});

beforeEach(() => setZone("UTC"));

describe("dates", () => {
  it("does day arithmetic across month ends and DST", () => {
    expect(addDaysKey("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDaysKey("2026-03-08", 1)).toBe("2026-03-09");
    expect(diffDaysKey("2026-03-10", "2026-03-01")).toBe(9);
  });
  it("computes week starts for Monday and Sunday weeks", () => {
    expect(weekStartKey("2026-11-07", 1)).toBe("2026-11-02");
    expect(weekStartKey("2026-11-07", 0)).toBe("2026-11-01");
    expect(weekStartKey("2026-11-08", 1)).toBe("2026-11-02");
    expect(weekStartKey("2026-11-09", 1)).toBe("2026-11-09");
  });
  it("keeps all-day tasks on their day in any timezone", () => {
    const iso = allDayIso("2026-11-07");
    for (const z of ["Pacific/Auckland", "America/Los_Angeles", "Asia/Kolkata"]) {
      setZone(z);
      expect(taskDayOf(iso, false)).toBe("2026-11-07");
    }
  });
  it("uses the configured timezone for timed tasks", () => {
    const iso = "2026-11-07T23:30:00.000Z";
    setZone("Asia/Kolkata");
    expect(taskDayOf(iso, true)).toBe("2026-11-08");
    setZone("America/New_York");
    expect(taskDayOf(iso, true)).toBe("2026-11-07");
    expect(isoAt("2026-11-07", 18)).toBe("2026-11-07T23:00:00.000Z");
  });
  it("marks overdue correctly for timed and all-day tasks", () => {
    const ref = Date.parse("2026-11-07T12:00:00.000Z");
    expect(isOverdue({ dueAt: "2026-11-07T11:00:00.000Z", timed: true, status: "todo" }, ref)).toBe(true);
    expect(isOverdue({ dueAt: "2026-11-07T13:00:00.000Z", timed: true, status: "todo" }, ref)).toBe(false);
    expect(isOverdue({ dueAt: allDayIso("2026-11-07"), timed: false, status: "todo" }, ref)).toBe(false);
    expect(isOverdue({ dueAt: allDayIso("2026-11-06"), timed: false, status: "todo" }, ref)).toBe(true);
    expect(isOverdue({ dueAt: allDayIso("2026-11-06"), timed: false, status: "done" }, ref)).toBe(false);
  });
  it("formats minutes", () => {
    expect(formatMinutes(45)).toBe("45m");
    expect(formatMinutes(60)).toBe("1h");
    expect(formatMinutes(95)).toBe("1h 35m");
  });
});

describe("recurrence", () => {
  it("advances by each frequency", () => {
    expect(nextDay({ freq: "daily", interval: 3 }, "2026-11-07")).toBe("2026-11-10");
    expect(nextDay({ freq: "weekly", interval: 2 }, "2026-11-07")).toBe("2026-11-21");
    expect(nextDay({ freq: "yearly", interval: 1 }, "2026-11-07")).toBe("2027-11-07");
  });
  it("clamps month ends", () => {
    expect(nextDay({ freq: "monthly", interval: 1 }, "2026-01-31")).toBe("2026-02-28");
    expect(nextDay({ freq: "yearly", interval: 1 }, "2028-02-29")).toBe("2029-02-28");
  });
  it("finds the next listed weekday and honours the interval on wrap", () => {
    const r = { freq: "weekly" as const, interval: 1, weekdays: [1, 3, 5] };
    expect(nextDay(r, "2026-11-09")).toBe("2026-11-11"); // Mon to Wed
    expect(nextDay(r, "2026-11-13")).toBe("2026-11-16"); // Fri to next Mon
    expect(nextDay({ ...r, interval: 2 }, "2026-11-13")).toBe("2026-11-23");
  });
  it("creates a reset copy of the task and shifts both dates", () => {
    let n = 0;
    const next = nextOccurrence(
      T({ recurrence: { freq: "daily", interval: 1 }, status: "done", completedAt: "2026-11-07T09:00:00.000Z", dueAt: allDayIso("2026-11-07"), startAt: allDayIso("2026-11-06"), checklist: [{ id: "cccccccc", text: "x", done: true }], actualMinutes: 5 }),
      () => `new-id-${++n}`,
      "2026-11-07T09:00:00.000Z",
    )!;
    expect(next).toMatchObject({ status: "todo", completedAt: null, actualMinutes: null, dueAt: allDayIso("2026-11-08"), startAt: allDayIso("2026-11-07") });
    expect(next.checklist[0].done).toBe(false);
    expect(next.recurrence).toEqual({ freq: "daily", interval: 1 });
  });
  it("keeps the wall-clock time across a daylight saving change", () => {
    setZone("America/New_York");
    // 1 Nov 2026 clocks go back; 9am must stay 9am.
    const next = nextOccurrence(T({ recurrence: { freq: "daily", interval: 1 }, timed: true, dueAt: isoAt("2026-10-31", 9) }), () => "new-id-001", "2026-10-31T09:00:00.000Z")!;
    expect(isoAt("2026-10-31", 9)).toBe("2026-10-31T13:00:00.000Z");
    expect(next.dueAt).toBe("2026-11-01T14:00:00.000Z");
  });
  it("finishing late does not create an occurrence that is already overdue", () => {
    const late = T({ recurrence: { freq: "daily", interval: 1 }, dueAt: allDayIso("2026-11-01") });
    expect(nextOccurrence(late, () => "new-id-001", "2026-11-07T12:00:00.000Z")!.dueAt).toBe(allDayIso("2026-11-07"));
    const weekly = T({ recurrence: { freq: "weekly", interval: 1, weekdays: [1] }, dueAt: allDayIso("2026-10-05") });
    expect(nextOccurrence(weekly, () => "new-id-001", "2026-11-07T12:00:00.000Z")!.dueAt).toBe(allDayIso("2026-11-09"));
  });
  it("stops at the until date and requires a date", () => {
    expect(nextOccurrence(T({ recurrence: { freq: "daily", interval: 1, until: "2026-11-07T00:00:00.000Z" }, dueAt: allDayIso("2026-11-07") }), () => "x", "2026-11-07T00:00:00.000Z")).toBeNull();
    expect(nextOccurrence(T({ recurrence: { freq: "daily", interval: 1 } }), () => "x", "2026-11-07T00:00:00.000Z")).toBeNull();
    expect(nextOccurrence(T(), () => "x", "2026-11-07T00:00:00.000Z")).toBeNull();
  });
  it("describes itself", () => {
    expect(describeRecurrence(null)).toBe("Does not repeat");
    expect(describeRecurrence({ freq: "weekly", interval: 1, weekdays: [1, 2, 3, 4, 5] })).toBe("Every weekday");
    expect(describeRecurrence({ freq: "daily", interval: 3 })).toBe("Every 3 days");
  });
});

describe("habit streaks", () => {
  const today = "2026-11-07"; // Saturday
  const daily = { id: "h", frequency: "daily" as const, weeklyTarget: 1, createdAt: "2026-10-01T00:00:00.000Z" };
  const logs = (...dates: string[]) => dates.map((date) => ({ habitId: "h", date }));

  it("counts consecutive days and tolerates today being unfinished", () => {
    expect(habitStats(daily, logs("2026-11-06", "2026-11-05"), today, 1).current).toBe(2);
    expect(habitStats(daily, logs("2026-11-07", "2026-11-06"), today, 1).current).toBe(2);
    expect(habitStats(daily, logs("2026-11-05"), today, 1).current).toBe(0);
  });
  it("tracks the longest run separately", () => {
    const s = habitStats(daily, logs("2026-10-10", "2026-10-11", "2026-10-12", "2026-11-07"), today, 1);
    expect(s).toMatchObject({ current: 1, longest: 3, total: 4 });
  });
  it("ignores other habits' logs", () => {
    expect(habitStats(daily, [{ habitId: "other", date: today }], today, 1).total).toBe(0);
  });
  it("scores weekly habits on meeting the target", () => {
    const weekly = { ...daily, frequency: "weekly" as const, weeklyTarget: 2 };
    // This week (from Nov 2): one so far. Last week: two. Week before: one.
    const s = habitStats(weekly, logs("2026-11-03", "2026-10-26", "2026-10-28", "2026-10-20"), today, 1);
    expect(s.current).toBe(1);
    expect(s.thisWeek).toBe(1);
    expect(s.unit).toBe("weeks");
    expect(habitStats(weekly, logs("2026-11-03", "2026-11-04", "2026-10-26", "2026-10-28"), today, 1).current).toBe(2);
  });
  it("does not penalise new habits on consistency", () => {
    const fresh = { ...daily, createdAt: "2026-11-06T00:00:00.000Z" };
    expect(habitStats(fresh, logs("2026-11-06", "2026-11-07"), today, 1).consistency).toBe(1);
  });
  it("knows whether a habit is still due today", () => {
    expect(habitDueToday({ ...daily, archivedAt: null }, logs(), today, 1)).toBe(true);
    expect(habitDueToday({ ...daily, archivedAt: null }, logs(today), today, 1)).toBe(false);
    expect(habitDueToday({ ...daily, archivedAt: "2026-11-01T00:00:00.000Z" }, logs(), today, 1)).toBe(false);
    const weekly = { ...daily, frequency: "weekly" as const, weeklyTarget: 2, archivedAt: null };
    expect(habitDueToday(weekly, logs("2026-11-03"), today, 1)).toBe(true);
    expect(habitDueToday(weekly, logs("2026-11-03", "2026-11-04"), today, 1)).toBe(false);
  });
});

describe("day planner", () => {
  const day = "2026-11-09";
  const nowMs = Date.parse("2026-11-09T00:00:00.000Z");
  const base = { settings, day, nowMs, todayKey: day };

  it("ranks overdue, then due today, then priority", () => {
    const overdue = T({ title: "overdue", dueAt: allDayIso("2026-11-05"), priority: 1 });
    const dueToday = T({ title: "today", dueAt: allDayIso(day), priority: 1 });
    const urgent = T({ title: "urgent", priority: 4 });
    const plan = planDay({ ...base, tasks: [urgent, dueToday, overdue] });
    expect(plan.slots.map((s) => s.title)).toEqual(["overdue", "today", "urgent"]);
  });
  it("gives reasons", () => {
    expect(scoreTask(T({ dueAt: allDayIso("2026-11-05"), priority: 3 }), day, settings, nowMs).reasons).toEqual(expect.arrayContaining(["High priority", "Overdue by 4 days"]));
  });
  it("schedules inside working hours without overlaps", () => {
    const tasks = [1, 2, 3].map((i) => T({ title: `t${i}`, dueAt: allDayIso(day), estimateMinutes: 60 }));
    const { slots } = planDay({ ...base, tasks });
    expect(slots[0].startMin).toBe(9 * 60);
    for (let i = 1; i < slots.length; i++) expect(slots[i].startMin).toBeGreaterThanOrEqual(slots[i - 1].endMin);
    expect(slots.at(-1)!.endMin).toBeLessThanOrEqual(18 * 60);
  });
  it("works around fixed appointments", () => {
    const meeting = T({ title: "meeting", timed: true, startAt: "2026-11-09T09:30:00.000Z", estimateMinutes: 60 });
    const task = T({ title: "task", dueAt: allDayIso(day), estimateMinutes: 60 });
    const { slots } = planDay({ ...base, tasks: [meeting, task] });
    expect(slots.find((s) => s.title === "meeting")).toMatchObject({ fixed: true, startMin: 570, endMin: 630 });
    // 60 minutes does not fit in the half hour before the meeting.
    expect(slots.find((s) => s.title === "task")!.startMin).toBe(630);
  });
  it("starts from the current time today", () => {
    const { slots } = planDay({ ...base, nowMs: Date.parse("2026-11-09T14:02:00.000Z"), tasks: [T({ dueAt: allDayIso(day) })] });
    expect(slots[0].startMin).toBe(14 * 60 + 5);
  });
  it("flags an overloaded day only for work that is actually due", () => {
    const due = Array.from({ length: 5 }, () => T({ dueAt: allDayIso(day), estimateMinutes: 120 }));
    const plan = planDay({ ...base, tasks: due });
    expect(plan.overloaded).toBe(true);
    expect(plan.unplanned.length).toBeGreaterThan(0);
    expect(plan.overloadMinutes).toBe(plan.unplanned.reduce((s, u) => s + u.minutes, 0));
    const backlog = Array.from({ length: 12 }, () => T({ priority: 2, estimateMinutes: 60 }));
    const relaxed = planDay({ ...base, tasks: backlog });
    expect(relaxed.unplanned.length).toBeGreaterThan(0);
    expect(relaxed.overloaded).toBe(false);
  });
  it("reports running out of day separately from being overloaded", () => {
    const plan = planDay({ ...base, nowMs: Date.parse("2026-11-09T19:00:00.000Z"), tasks: [T({ dueAt: allDayIso(day), estimateMinutes: 30 })] });
    expect(plan.afterHours).toBe(true);
    expect(plan.overloaded).toBe(false);
    expect(plan.unplanned).toHaveLength(1);
    expect(planDay({ ...base, tasks: [] }).afterHours).toBe(false);
  });
  it("ignores done, archived, subtasks and future work", () => {
    const plan = planDay({
      ...base,
      tasks: [T({ status: "done", dueAt: allDayIso(day) }), T({ archivedAt: "2026-11-01T00:00:00.000Z", dueAt: allDayIso(day) }), T({ parentId: "pppppppp", dueAt: allDayIso(day) }), T({ dueAt: allDayIso("2026-12-25") }), T({ priority: 0 })],
    });
    expect(plan.slots).toEqual([]);
    expect(plan.unplanned).toEqual([]);
  });
  it("forecasts load, rolling overdue onto today", () => {
    const days = forecast([T({ dueAt: allDayIso("2026-11-01"), estimateMinutes: 400 }), T({ dueAt: allDayIso("2026-11-10"), estimateMinutes: 30 })], day, 3, settings);
    expect(days[0]).toMatchObject({ minutes: 400, overloaded: true });
    expect(days[1]).toMatchObject({ minutes: 30, overloaded: false });
    expect(days[2].count).toBe(0);
  });
  it("formats slots", () => {
    expect(formatSlot(0)).toBe("12:00 AM");
    expect(formatSlot(9 * 60 + 5)).toBe("9:05 AM");
    expect(formatSlot(12 * 60)).toBe("12:00 PM");
    expect(formatSlot(18 * 60 + 30)).toBe("6:30 PM");
  });
});

describe("analytics", () => {
  const today = "2026-11-07";
  const done = (date: string, extra: Partial<Task> = {}) => T({ status: "done", completedAt: `${date}T12:00:00.000Z`, ...extra });

  it("counts daily completions and ignores subtasks", () => {
    const rows = dailyCompletion([done("2026-11-07"), done("2026-11-07"), done("2026-11-06"), done("2026-11-07", { parentId: "pppppppp" })], today, 3);
    expect(rows.map((r) => r.completed)).toEqual([0, 1, 2]);
    expect(rows.at(-1)!.date).toBe(today);
  });
  it("buckets days using the user's timezone", () => {
    setZone("Asia/Kolkata");
    const rows = dailyCompletion([T({ status: "done", completedAt: "2026-11-07T20:00:00.000Z" })], "2026-11-08", 2);
    expect(rows.at(-1)).toMatchObject({ date: "2026-11-08", completed: 1 });
  });
  it("aggregates weeks and months", () => {
    const weeks = weeklyTrend([done("2026-11-07"), done("2026-11-02"), done("2026-11-01")], today, 1, 2);
    expect(weeks.map((w) => w.completed)).toEqual([1, 2]);
    const months = monthlyTrend([done("2026-11-07"), done("2026-10-01"), done("2025-11-30")], today, 3);
    expect(months.map((m) => [m.month, m.completed])).toEqual([["2026-09", 0], ["2026-10", 1], ["2026-11", 1]]);
  });
  it("computes streaks", () => {
    const tasks = [done("2026-11-06"), done("2026-11-05"), done("2026-10-01"), done("2026-10-02"), done("2026-10-03")];
    expect(productivityStreak(tasks, today)).toEqual({ current: 2, longest: 3 });
    expect(productivityStreak([done("2026-11-01")], today).current).toBe(0);
  });
  it("is empty rather than invented with no data", () => {
    expect(productivityStreak([], today)).toEqual({ current: 0, longest: 0 });
    expect(dailyCompletion([], today, 7).every((d) => d.completed === 0)).toBe(true);
    expect(qualityStats([])).toEqual({ onTimeRate: null, estimateRatio: null, estimateSamples: 0 });
    expect(focusStats([], today)).toMatchObject({ todayMinutes: 0, totalMinutes: 0 });
  });
  it("distributes open tasks by priority and finds overdue", () => {
    const tasks = [T({ priority: 4 }), T({ priority: 4 }), T({ priority: 1 }), T({ priority: 4, status: "done" })];
    expect(priorityDistribution(tasks).find((p) => p.priority === 4)!.count).toBe(2);
    const late = T({ dueAt: allDayIso("2026-11-01") });
    expect(overdueTasks([late, T({ dueAt: allDayIso("2026-11-01"), archivedAt: "2026-11-02T00:00:00.000Z" })], Date.parse("2026-11-07T00:00:00Z"))).toEqual([late]);
  });
  it("calculates project and goal progress", () => {
    const tasks = [T({ projectId: "pppppppp", status: "done" }), T({ projectId: "pppppppp" }), T({ projectId: "pppppppp", archivedAt: "2026-11-02T00:00:00.000Z" }), T({ projectId: "qqqqqqqq" })];
    expect(projectProgress({ id: "pppppppp" }, tasks)).toEqual({ total: 2, done: 1, percent: 50 });
    expect(projectProgress({ id: "none-none" }, tasks).percent).toBe(0);
    expect(goalProgress({ milestones: [{ doneAt: "x" }, { doneAt: null }], projectIds: ["pppppppp"] }, tasks)).toEqual({ total: 4, done: 2, percent: 50 });
  });
  it("calculates on-time and estimate accuracy", () => {
    const q = qualityStats([
      done("2026-11-01", { dueAt: allDayIso("2026-11-01"), estimateMinutes: 10, actualMinutes: 20 }),
      done("2026-11-05", { dueAt: allDayIso("2026-11-01"), estimateMinutes: 10, actualMinutes: 10 }),
    ]);
    expect(q.onTimeRate).toBe(50);
    expect(q.estimateRatio).toBe(1.5);
  });
});

describe("task filtering and ordering", () => {
  const a = T({ title: "Alpha report", priority: 1, dueAt: allDayIso("2026-12-01"), projectId: "pppppppp", labelIds: ["llllllll"] });
  const b = T({ title: "Beta", description: "see the report", priority: 4, status: "in_progress" });
  const c = T({ title: "Gamma", status: "done" });
  const d = T({ title: "Delta", archivedAt: "2026-11-01T00:00:00.000Z" });
  const sub = T({ title: "Sub report", parentId: a.id });
  const all = [a, b, c, d, sub];

  it("separates active, completed and archived and hides subtasks", () => {
    expect(filterTasks(all, EMPTY_FILTERS)).toEqual([a, b]);
    expect(filterTasks(all, { ...EMPTY_FILTERS, view: "completed" })).toEqual([c]);
    expect(filterTasks(all, { ...EMPTY_FILTERS, view: "archived" })).toEqual([d]);
  });
  it("searches titles and descriptions case-insensitively", () => {
    expect(filterTasks(all, { ...EMPTY_FILTERS, query: "REPORT" })).toEqual([a, b]);
  });
  it("filters by each field", () => {
    expect(filterTasks(all, { ...EMPTY_FILTERS, priorities: [4] })).toEqual([b]);
    expect(filterTasks(all, { ...EMPTY_FILTERS, statuses: ["in_progress"] })).toEqual([b]);
    expect(filterTasks(all, { ...EMPTY_FILTERS, projectId: "pppppppp" })).toEqual([a]);
    expect(filterTasks(all, { ...EMPTY_FILTERS, projectId: "none" })).toEqual([b]);
    expect(filterTasks(all, { ...EMPTY_FILTERS, labelId: "llllllll" })).toEqual([a]);
    expect(filterTasks(all, { ...EMPTY_FILTERS, due: "none" })).toEqual([b]);
  });
  it("sorts", () => {
    expect(sortTasks([a, b], "priority")[0]).toBe(b);
    expect(sortTasks([b, a], "due")[0]).toBe(a);
    expect(sortTasks([b, a], "title")[0]).toBe(a);
  });
  it("computes positions between neighbours", () => {
    expect(positionBetween(10, 20)).toBe(15);
    expect(positionBetween(undefined, 20)).toBeLessThan(20);
    expect(positionBetween(10, undefined)).toBeGreaterThan(10);
  });
  it("reschedules, keeping the start-to-due gap", () => {
    const t = T({ startAt: allDayIso("2026-11-01"), dueAt: allDayIso("2026-11-03") });
    expect(rescheduleTask(t, { allDayKey: "2026-11-10", timed: false }, allDayIso)).toEqual({ timed: false, startAt: allDayIso("2026-11-10"), dueAt: allDayIso("2026-11-12") });
    expect(rescheduleTask(T({ dueAt: allDayIso("2026-11-01") }), { startIso: "2026-11-05T15:00:00.000Z", timed: true }, allDayIso)).toEqual({ timed: true, dueAt: "2026-11-05T15:00:00.000Z" });
  });
});

describe("notification rules", () => {
  const t0 = Date.parse("2026-11-07T12:00:00.000Z");
  const alerts = (d: Partial<AppData>, now = t0) => computeAlerts(empty(d), now, "2026-11-07");

  it("reminds inside the reminder window only", () => {
    const t = T({ title: "x", timed: true, dueAt: "2026-11-07T12:10:00.000Z", reminderMinutes: 15 });
    expect(alerts({ tasks: [t] })[0].type).toBe("reminder");
    expect(alerts({ tasks: [{ ...t, dueAt: "2026-11-07T13:00:00.000Z" }] })).toEqual([]);
  });
  it("does not repeat an alert, including a dismissed one", () => {
    const t = T({ timed: true, dueAt: "2026-11-07T12:10:00.000Z" });
    const [a] = alerts({ tasks: [t] });
    expect(alerts({ tasks: [t], notifications: [{ id: "n", ...a, readAt: null, dismissedAt: "2026-11-07T12:00:00.000Z", createdAt: "2026-11-07T12:00:00.000Z" }] })).toEqual([]);
  });
  it("re-arms after rescheduling", () => {
    const t = T({ timed: true, dueAt: "2026-11-07T12:10:00.000Z" });
    const [a] = alerts({ tasks: [t] });
    const moved = { ...t, dueAt: "2026-11-07T12:12:00.000Z" };
    expect(alerts({ tasks: [moved], notifications: [{ id: "n", ...a, readAt: null, dismissedAt: null, createdAt: "x" }] })).toHaveLength(1);
  });
  it("alerts overdue work once, as a digest when there is a lot", () => {
    expect(alerts({ tasks: [T({ dueAt: allDayIso("2026-11-06") })] }).map((a) => a.type)).toEqual(["overdue"]);
    const many = Array.from({ length: 5 }, () => T({ dueAt: allDayIso("2026-11-06") }));
    const result = alerts({ tasks: many });
    expect(result).toHaveLength(1);
    expect(result[0].title).toBe("5 tasks are overdue");
  });
  it("does not re-alert when overdue work is completed after a digest", () => {
    const many = Array.from({ length: 5 }, () => T({ dueAt: allDayIso("2026-11-06") }));
    const [digest] = alerts({ tasks: many });
    const notifications = [{ id: "n", ...digest, readAt: null, dismissedAt: null, createdAt: "2026-11-07T12:00:00.000Z" }];
    expect(alerts({ tasks: many, notifications })).toEqual([]);
    expect(alerts({ tasks: many.slice(0, 4), notifications })).toEqual([]);
    expect(alerts({ tasks: many.slice(0, 2), notifications })).toEqual([]);
    // Something going overdue after the digest still alerts.
    const newlyLate = T({ title: "fresh", timed: true, dueAt: "2026-11-07T12:30:00.000Z" });
    const result = alerts({ tasks: [...many, newlyLate], notifications }, Date.parse("2026-11-07T13:00:00.000Z"));
    expect(result.map((a) => a.title)).toEqual(["Overdue: fresh"]);
  });
  it("reminds before scheduled work starts, and honours 'no reminder'", () => {
    const t = T({ timed: true, startAt: "2026-11-07T12:10:00.000Z", reminderMinutes: 15 });
    expect(alerts({ tasks: [t] })[0].title).toContain("Coming up");
    expect(alerts({ tasks: [{ ...t, reminderMinutes: 0 }] })).toEqual([]);
    expect(alerts({ tasks: [T({ dueAt: allDayIso("2026-11-07"), reminderMinutes: 0 })] })).toEqual([]);
  });
  it("skips old overdue work, completed tasks and subtasks", () => {
    expect(alerts({ tasks: [T({ dueAt: allDayIso("2026-10-01") }), T({ status: "done", dueAt: allDayIso("2026-11-06") }), T({ parentId: "pppppppp", dueAt: allDayIso("2026-11-06") })] })).toEqual([]);
  });
  it("reminds about habits after their time, if still open", () => {
    const h = { id: "habit-001", name: "Read", description: "", color: "#000000", icon: "x", frequency: "daily" as const, weeklyTarget: 1, reminderTime: "11:00", archivedAt: null, createdAt: "2026-01-01T00:00:00.000Z" };
    expect(alerts({ habits: [h] })[0].type).toBe("habit");
    expect(alerts({ habits: [{ ...h, reminderTime: "13:00" }] })).toEqual([]);
    expect(alerts({ habits: [h], habitLogs: [{ habitId: h.id, date: "2026-11-07" }] })).toEqual([]);
  });
  it("respects preferences", () => {
    const user = { ...empty().user, settings: { ...settings, notifyOverdue: false } };
    expect(computeAlerts(empty({ user, tasks: [T({ dueAt: allDayIso("2026-11-06") })] }), t0, "2026-11-07")).toEqual([]);
  });
});

describe("assistant", () => {
  const today = "2026-11-07";
  it("breaks goals down using matching templates", () => {
    expect(breakdownGoal("Learn Spanish").template).toBe("learning");
    expect(breakdownGoal("Launch my app").template).toBe("launch");
    expect(breakdownGoal("Run a marathon").template).toBe("health");
    expect(breakdownGoal("zzz").template).toBe("general");
    expect(breakdownGoal("zzz").steps.length).toBeGreaterThan(3);
  });
  it("suggests priority from wording and deadline", () => {
    const base = { description: "", dueAt: null, timed: false, status: "todo" as const };
    expect(suggestPriority({ ...base, title: "Urgent server fix", dueAt: allDayIso("2026-11-07") }, today).priority).toBe(4);
    expect(suggestPriority({ ...base, title: "Submit tax form" }, today).priority).toBe(2);
    expect(suggestPriority({ ...base, title: "Maybe tidy shed" }, today).priority).toBe(0);
  });
  it("answers each intent from real data", () => {
    const d = empty({ tasks: [T({ title: "Late thing", dueAt: allDayIso("2026-11-01"), priority: 3 })] });
    expect(respond("what's overdue?", d, today).bullets![0]).toContain("Late thing");
    expect(respond("what should I do next", d, today).text).toContain("Late thing");
    expect(respond("summarize my week", d, today).bullets!.join(" ")).toContain("overdue");
    expect(respond("am I overloaded?", d, today).text).toContain("No overloaded");
    expect(respond("how are my habits", d, today).text).toContain("no habits");
    expect(respond("Plan my day", d, today).actions![0].kind).toBe("navigate");
  });
  it("creates nothing itself: actions are offered for approval", () => {
    const d = empty();
    const add = respond("add call the bank tomorrow at 10am", d, today);
    expect(add.actions![0].kind).toBe("create-task");
    const b = respond("Break down: learn Spanish", d, today);
    expect(b.actions!.map((a) => a.kind)).toEqual(["create-goal", "create-tasks"]);
    expect(d.tasks).toEqual([]);
  });
  it("is honest when it does not understand", () => {
    expect(respond("purple monkey dishwasher", empty(), today).text).toContain("did not recognise");
  });
});

describe("sign-in redirect safety", () => {
  const origin = "https://app.test";
  it("allows same-site paths", () => {
    expect(safeNextPath("/tasks?task=1#x", origin)).toBe("/tasks?task=1#x");
    expect(safeNextPath(null, origin)).toBe("/");
  });
  it.each(["https://evil.example/", "//evil.example", "/\\evil.example", "\\\\evil.example", "/\t/evil.example", "\t//evil.example", "/\n/evil.example", "javascript:alert(1)", "/login", "/register"])("refuses %j", (next) => {
    expect(safeNextPath(next, origin)).toBe("/");
  });
});

describe("list performance helpers", () => {
  it("counts subtasks per parent, and rebuilds for a new list", () => {
    const list = [T({ parentId: "parent-01", status: "done" }), T({ parentId: "parent-01" }), T({ parentId: "parent-02" })];
    expect(subtaskProgress(list, "parent-01")).toBe("1/2");
    expect(subtaskProgress(list, "parent-02")).toBe("0/1");
    expect(subtaskProgress(list, "nobody-00")).toBe("");
    expect(subtaskProgress([...list, T({ parentId: "nobody-00" })], "nobody-00")).toBe("0/1");
  });
  it("day cache follows the timezone", () => {
    const iso = "2026-11-07T23:30:00.000Z";
    setZone("America/New_York");
    expect(dayKey(iso)).toBe("2026-11-07");
    setZone("Asia/Kolkata");
    expect(dayKey(iso)).toBe("2026-11-08");
  });
});

describe("commands", () => {
  it("applying the same create twice changes nothing, for every kind of record", () => {
    const at = "2026-11-07T10:00:00.000Z";
    const creates: Command[] = [
      { type: "project.create", data: { id: "proj-0001", name: "P", createdAt: at } },
      { type: "label.create", data: { id: "label-001", name: "L", color: "#000000" } },
      { type: "category.create", data: { id: "categ-001", name: "C", color: "#000000" } },
      { type: "habit.create", data: { id: "habit-001", name: "H", createdAt: at } },
      { type: "goal.create", data: { id: "goal-0001", title: "G", createdAt: at } },
      { type: "milestone.create", data: { id: "miles-001", goalId: "goal-0001", title: "M", position: 0 } },
      { type: "focus.create", data: { id: "focus-001", taskId: null, kind: "pomodoro", plannedSeconds: 60, actualSeconds: 60, completed: true, startedAt: at, endedAt: at } },
    ];
    const once = creates.reduce(applyCommand, empty());
    const twice = creates.reduce(applyCommand, once);
    expect(twice).toEqual(once);
    expect(once.goals[0].milestones).toHaveLength(1);
  });
  const at = "2026-11-07T10:00:00.000Z";
  it("validates input", () => {
    expect(() => commandSchema.parse({ type: "task.create", data: { id: "short", title: "x", createdAt: at } })).toThrow();
    expect(() => commandSchema.parse({ type: "task.create", data: { id: "valid-id-1", title: "   ", createdAt: at } })).toThrow();
    expect(() => commandSchema.parse({ type: "task.update", id: "valid-id-1", patch: { priority: 9 }, at })).toThrow();
    expect(() => commandSchema.parse({ type: "task.update", id: "valid-id-1", patch: { dueAt: "tomorrow" }, at })).toThrow();
    expect(() => commandSchema.parse({ type: "drop.everything" })).toThrow();
    expect(commandSchema.parse({ type: "task.create", data: { id: "valid-id-1", title: "  ok  ", createdAt: at } })).toMatchObject({ data: { title: "ok" } });
  });
  it("applies optimistically and purely", () => {
    const start = empty();
    const created = applyCommand(start, { type: "task.create", data: { id: "valid-id-1", title: "x", createdAt: at } });
    expect(start.tasks).toEqual([]);
    expect(created.tasks[0]).toMatchObject({ id: "valid-id-1", status: "todo", priority: 0, labelIds: [], checklist: [] });
    expect(applyCommand(created, { type: "task.update", id: "valid-id-1", patch: { status: "done" }, at }).tasks[0]).toMatchObject({ status: "done", updatedAt: at });
  });
  it("create is idempotent, so a replayed queue cannot duplicate", () => {
    const c: Command = { type: "task.create", data: { id: "valid-id-1", title: "x", createdAt: at } };
    expect(applyCommand(applyCommand(empty(), c), c).tasks).toHaveLength(1);
  });
  it("delete cascades to subtasks and detaches focus history", () => {
    const parent = T({ id: "parent-id" });
    const child = T({ id: "child-id-", parentId: "parent-id" });
    const grand = T({ id: "grand-id-", parentId: "child-id-" });
    const other = T({ id: "other-id-" });
    const focus = { id: "focus-id", taskId: "child-id-", kind: "pomodoro" as const, plannedSeconds: 60, actualSeconds: 60, completed: true, startedAt: at, endedAt: at };
    const next = applyCommand(empty({ tasks: [parent, child, grand, other], focusSessions: [focus] }), { type: "task.delete", id: "parent-id" });
    expect(next.tasks.map((t) => t.id)).toEqual(["other-id-"]);
    expect(next.focusSessions[0].taskId).toBeNull();
  });
  it("deleting a project keeps tasks; deleting a label unlinks it", () => {
    let d = empty({ tasks: [T({ id: "t-1-aaaaa", projectId: "project-1", labelIds: ["label-001"] })], projects: [{ id: "project-1", name: "P", description: "", color: "#000000", icon: "x", deadline: null, archivedAt: null, createdAt: at }], labels: [{ id: "label-001", name: "L", color: "#000000" }] });
    d = applyCommand(d, { type: "project.delete", id: "project-1" });
    d = applyCommand(d, { type: "label.delete", id: "label-001" });
    expect(d.tasks[0]).toMatchObject({ projectId: null, labelIds: [] });
  });
  it("toggles habit logs without duplicates", () => {
    let d = empty();
    const log = (done: boolean): Command => ({ type: "habit.log", habitId: "habit-001", date: "2026-11-07", done });
    d = applyCommand(applyCommand(d, log(true)), log(true));
    expect(d.habitLogs).toHaveLength(1);
    expect(applyCommand(d, log(false)).habitLogs).toHaveLength(0);
  });
  it("soft-deletes notifications so dedupe keys survive", () => {
    let d = empty();
    d = applyCommand(d, { type: "notification.create", data: { id: "notif-001", type: "system", title: "t", body: "", href: null, dedupeKey: "k", createdAt: at } });
    d = applyCommand(d, { type: "notification.delete", id: "notif-001", at });
    expect(d.notifications[0].dismissedAt).toBe(at);
    expect(dayKey(at)).toBe("2026-11-07");
  });
});
