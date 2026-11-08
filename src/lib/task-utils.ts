import { addDaysKey, anchorDay, dayKey, dueDay, isOverdue, todayKey } from "./dates";
import type { Status, Task } from "./types";

export type TaskFilters = {
  query: string;
  statuses: Status[];
  priorities: number[];
  projectId: string | "none" | null;
  categoryId: string | null;
  labelId: string | null;
  due: "any" | "overdue" | "today" | "week" | "none";
  view: "active" | "completed" | "archived" | "all";
};

export const EMPTY_FILTERS: TaskFilters = { query: "", statuses: [], priorities: [], projectId: null, categoryId: null, labelId: null, due: "any", view: "active" };

export type SortKey = "manual" | "priority" | "due" | "created" | "title" | "updated";

export function filterTasks(tasks: Task[], f: TaskFilters): Task[] {
  const q = f.query.trim().toLowerCase();
  const today = todayKey();
  const week = addDaysKey(today, 7);
  return tasks.filter((t) => {
    if (t.parentId) return false;
    if (f.view === "active" && (t.archivedAt || t.status === "done")) return false;
    if (f.view === "completed" && (t.archivedAt || t.status !== "done")) return false;
    if (f.view === "archived" && !t.archivedAt) return false;
    if (q && !t.title.toLowerCase().includes(q) && !t.description.toLowerCase().includes(q)) return false;
    if (f.statuses.length && !f.statuses.includes(t.status)) return false;
    if (f.priorities.length && !f.priorities.includes(t.priority)) return false;
    if (f.projectId === "none" && t.projectId) return false;
    if (f.projectId && f.projectId !== "none" && t.projectId !== f.projectId) return false;
    if (f.categoryId && t.categoryId !== f.categoryId) return false;
    if (f.labelId && !t.labelIds.includes(f.labelId)) return false;
    const due = dueDay(t);
    if (f.due === "overdue" && !isOverdue(t)) return false;
    if (f.due === "today" && due !== today) return false;
    if (f.due === "week" && (!due || due < today || due > week)) return false;
    if (f.due === "none" && due) return false;
    return true;
  });
}

const dueValue = (t: Task) => (t.dueAt ? (t.timed ? t.dueAt : t.dueAt.slice(0, 10) + "T23:59:59.999Z") : "￿");

export function sortTasks(tasks: Task[], key: SortKey): Task[] {
  const list = [...tasks];
  switch (key) {
    case "manual":
      return list.sort((a, b) => a.position - b.position);
    case "priority":
      return list.sort((a, b) => b.priority - a.priority || dueValue(a).localeCompare(dueValue(b)));
    case "due":
      return list.sort((a, b) => dueValue(a).localeCompare(dueValue(b)) || b.priority - a.priority);
    case "created":
      return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    case "updated":
      return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    case "title":
      return list.sort((a, b) => a.title.localeCompare(b.title));
  }
}

/** Position that places an item between two neighbours in a sorted list. */
export function positionBetween(before: number | undefined, after: number | undefined): number {
  if (before === undefined && after === undefined) return Date.now();
  if (before === undefined) return (after as number) - 1024;
  if (after === undefined) return before + 1024;
  return (before + after) / 2;
}

export const subtasksOf = (tasks: Task[], id: string) => tasks.filter((t) => t.parentId === id).sort((a, b) => a.position - b.position);

const subtaskCache = new WeakMap<Task[], Map<string, string>>();

/**
 * "done/total" per parent, built once per tasks array. Every visible row asks for this,
 * so scanning all tasks per row would make large lists quadratically slow.
 */
export function subtaskProgress(tasks: Task[], id: string): string {
  let index = subtaskCache.get(tasks);
  if (!index) {
    const counts = new Map<string, [number, number]>();
    for (const t of tasks) {
      if (!t.parentId) continue;
      const c = counts.get(t.parentId) ?? [0, 0];
      c[1]++;
      if (t.status === "done") c[0]++;
      counts.set(t.parentId, c);
    }
    index = new Map([...counts].map(([k, [done, total]]) => [k, `${done}/${total}`]));
    subtaskCache.set(tasks, index);
  }
  return index.get(id) ?? "";
}

export function tasksOnDay(tasks: Task[], day: string) {
  return tasks.filter((t) => !t.archivedAt && !t.parentId && anchorDay(t) === day);
}

/** Moves a task's dates to a new day (and time), keeping the gap between start and due. */
export function rescheduleTask(t: Task, target: { startIso?: string; allDayKey?: string; timed: boolean }, toIso: (key: string) => string): Partial<Task> {
  const usesStart = !!t.startAt;
  const oldAnchor = t.startAt ?? t.dueAt;
  const nextAnchor = target.startIso ?? toIso(target.allDayKey!);
  const patch: Partial<Task> = { timed: target.timed };
  if (usesStart) patch.startAt = nextAnchor;
  else patch.dueAt = nextAnchor;
  if (usesStart && t.dueAt && oldAnchor) {
    const delta = Date.parse(nextAnchor) - Date.parse(oldAnchor);
    const shifted = new Date(Date.parse(t.dueAt) + delta).toISOString();
    // When leaving timed mode the deadline must also become date-only.
    const dueKey = t.timed ? dayKey(shifted) : shifted.slice(0, 10);
    patch.dueAt = target.timed ? shifted : `${dueKey}T00:00:00.000Z`;
  }
  return patch;
}
