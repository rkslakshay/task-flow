"use client";

import { toast } from "sonner";
import type { Command } from "@/lib/commands";
import { overdueTasks } from "@/lib/analytics";
import { addDaysKey, allDayIso, at, dayKey, diffDaysKey, dueDay, isoAt } from "@/lib/dates";
import type { ParsedTask } from "@/lib/parser";
import { nextOccurrence } from "@/lib/recurrence";
import { subtasksOf } from "@/lib/task-utils";
import { PALETTE, type Project, type Status, type Task } from "@/lib/types";
import { dispatch, getData } from "./store";

export const newId = () => crypto.randomUUID();
export const nowIso = () => new Date().toISOString();

type TaskInput = Partial<Omit<Task, "id" | "createdAt" | "updatedAt">> & { title: string };

function createCommandFor(input: TaskInput, id = newId()): Command {
  const d = getData();
  const data = { priority: d.user.settings.defaultPriority, ...input };
  const { recurrence, ...rest } = data;
  return { type: "task.create", data: { ...rest, recurrence: recurrence ?? null, id, createdAt: nowIso() } } as Command;
}

/*
 * Every helper here reports whether its change was actually applied (see dispatch). Success
 * toasts and Undo offers are shown only then, so a refused change (a read-only demo account,
 * invalid input) is never announced as done.
 */

/** The new task's id, or null when nothing was saved. */
export function createTask(input: TaskInput): string | null {
  const id = newId();
  return dispatch(createCommandFor(input, id)) ? id : null;
}

export const updateTask = (id: string, patch: Partial<Task>): boolean => dispatch({ type: "task.update", id, patch: patch as never, at: nowIso() });

const statusPatch = (status: Status): Partial<Task> => ({ status, completedAt: status === "done" ? nowIso() : null });

/** Changes status, handling completion time and spawning the next instance of a recurring task. */
export function setStatus(task: Task, status: Status, extra: Partial<Task> = {}): Task | null {
  return applyStatus(task, status, extra).spawned;
}

/** setStatus, also saying whether the change was applied. */
function applyStatus(task: Task, status: Status, extra: Partial<Task> = {}): { applied: boolean; spawned: Task | null } {
  if (status === task.status && !Object.keys(extra).length) return { applied: false, spawned: null };
  const at = nowIso();
  const cmds: Command[] = [];
  let spawned: Task | null = null;

  if (status === "done" && task.status !== "done" && task.recurrence) {
    spawned = nextOccurrence(task, newId, at);
    // The series moves on to the new task, so reopening this one cannot duplicate it.
    cmds.push({ type: "task.update", id: task.id, patch: { ...statusPatch(status), ...extra, recurrence: null } as never, at });
    if (spawned) {
      const { updatedAt: _u, ...data } = spawned;
      void _u;
      cmds.push({ type: "task.create", data: data as never });
      for (const sub of subtasksOf(getData().tasks, task.id)) {
        const { updatedAt: _s, ...subData } = { ...sub, id: newId(), parentId: spawned.id, status: "todo" as const, completedAt: null, createdAt: at, actualMinutes: null };
        void _s;
        cmds.push({ type: "task.create", data: subData as never });
      }
    }
  } else {
    cmds.push({ type: "task.update", id: task.id, patch: { ...(status !== task.status ? statusPatch(status) : {}), ...extra } as never, at });
  }
  const applied = dispatch(...cmds);
  return { applied, spawned: applied ? spawned : null };
}

export function toggleDone(task: Task) {
  const status: Status = task.status === "done" ? "todo" : "done";
  const { applied, spawned } = applyStatus(task, status);
  if (applied && status === "done") {
    toast.success(spawned ? "Completed. Next occurrence scheduled." : "Task completed", {
      action: spawned
        ? undefined
        : {
            label: "Undo",
            onClick: () => setStatus({ ...task, status: "done" }, task.status),
          },
    });
  }
}

/** The copy's id, or null when nothing was saved. */
export function duplicateTask(task: Task): string | null {
  const d = getData();
  const id = newId();
  const { id: _i, createdAt: _c, updatedAt: _u, completedAt: _d, archivedAt: _a, ...rest } = task;
  void [_i, _c, _u, _d, _a];
  const cmds: Command[] = [
    createCommandFor({ ...rest, title: `${task.title} (copy)`, status: "todo", checklist: task.checklist.map((c) => ({ ...c, id: newId(), done: false })), actualMinutes: null, position: task.position + 0.5 }, id),
  ];
  for (const sub of subtasksOf(d.tasks, task.id)) {
    const { id: _si, createdAt: _sc, updatedAt: _su, completedAt: _sd, archivedAt: _sa, ...subRest } = sub;
    void [_si, _sc, _su, _sd, _sa];
    cmds.push(createCommandFor({ ...subRest, parentId: id, status: "todo" }));
  }
  if (!dispatch(...cmds)) return null;
  toast.success("Task duplicated");
  return id;
}

export function archiveTasks(ids: string[]) {
  const at = nowIso();
  if (!dispatch(...ids.map((id): Command => ({ type: "task.update", id, patch: { archivedAt: at }, at })))) return;
  toast.success(ids.length === 1 ? "Task archived" : `${ids.length} tasks archived`, {
    action: { label: "Undo", onClick: () => restoreTasks(ids) },
  });
}

export function restoreTasks(ids: string[]) {
  const at = nowIso();
  dispatch(...ids.map((id): Command => ({ type: "task.update", id, patch: { archivedAt: null }, at })));
}

/** Recreates a task exactly as it was, keeping its id, dates, labels and checklist. */
const recreateCommand = (t: Task): Command => {
  const { updatedAt: _u, ...data } = t;
  void _u;
  return { type: "task.create", data } as Command;
};

export function deleteTasks(ids: string[]) {
  // Keep full copies first, subtasks included, so the delete can be undone exactly.
  const all = getData().tasks;
  const gone = new Set(ids);
  for (let grew = true; grew; ) {
    grew = false;
    for (const t of all) {
      if (t.parentId && gone.has(t.parentId) && !gone.has(t.id)) {
        gone.add(t.id);
        grew = true;
      }
    }
  }
  const saved = all.filter((t) => gone.has(t.id));
  // Parents must be recreated before their subtasks.
  const ordered: Task[] = [];
  const placed = new Set<string>();
  while (ordered.length < saved.length) {
    const before = ordered.length;
    for (const t of saved) {
      if (!placed.has(t.id) && (!t.parentId || placed.has(t.parentId) || !gone.has(t.parentId))) {
        ordered.push(t);
        placed.add(t.id);
      }
    }
    if (ordered.length === before) break;
  }
  // Deleting a parent removes its subtasks, so only the top-most selected tasks are sent.
  const roots = saved.filter((t) => ids.includes(t.id) && !(t.parentId && gone.has(t.parentId))).map((t) => t.id);
  if (!dispatch(...roots.map((id): Command => ({ type: "task.delete", id })))) return;
  toast.success(ids.length === 1 ? "Task deleted" : `${ids.length} tasks deleted`, {
    duration: 8000,
    action: { label: "Undo", onClick: () => dispatch(...ordered.map(recreateCommand)) },
  });
}

const colorFor = (s: string) => PALETTE[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];

/** The new project's id, or null when nothing was saved. */
export function createProject(input: Partial<Project> & { name: string }): string | null {
  const id = newId();
  return dispatch({ type: "project.create", data: { ...input, id, createdAt: nowIso() } as never }) ? id : null;
}

/** Finds a label by name (case-insensitive), or prepares the command that creates it. */
export function ensureLabelCommand(name: string): { id: string; command?: Command } {
  const found = getData().labels.find((l) => l.name.toLowerCase() === name.toLowerCase());
  if (found) return { id: found.id };
  const id = newId();
  return { id, command: { type: "label.create", data: { id, name, color: colorFor(name) } } };
}

/** Saves a parsed quick-capture entry, resolving #project and @label names to real records. Null when nothing was saved. */
export function createFromParsed(p: ParsedTask, overrides: Partial<Task> = {}): string | null {
  const d = getData();
  const cmds: Command[] = [];
  let projectId: string | null = overrides.projectId ?? null;
  if (p.projectName && !projectId) {
    const found = d.projects.find((x) => x.name.toLowerCase() === p.projectName!.toLowerCase());
    if (found) projectId = found.id;
    else {
      projectId = newId();
      cmds.push({ type: "project.create", data: { id: projectId, name: p.projectName, color: colorFor(p.projectName), createdAt: nowIso() } });
    }
  }
  const labelIds: string[] = [...(overrides.labelIds ?? [])];
  for (const name of p.labelNames) {
    const r = ensureLabelCommand(name);
    if (r.command) cmds.push(r.command);
    labelIds.push(r.id);
  }
  const id = newId();
  const settings = d.user.settings;
  const reminder = p.reminderMinutes ?? (p.dueAt && p.timed ? settings.defaultReminderMinutes : null);
  cmds.push(
    createCommandFor(
      {
        title: p.title,
        dueAt: p.dueAt,
        timed: p.timed,
        priority: p.priority ?? settings.defaultPriority,
        estimateMinutes: p.estimateMinutes,
        recurrence: p.recurrence,
        reminderMinutes: reminder,
        ...overrides,
        projectId,
        labelIds,
      },
      id,
    ),
  );
  return dispatch(...cmds) ? id : null;
}

export const dayIso = allDayIso;

export function addSubtask(parent: Task, title: string) {
  return createTask({ title, parentId: parent.id, projectId: parent.projectId, position: Date.now(), priority: 0 });
}

/** Moves a date by whole days, keeping its time of day (and all-day dates all-day). */
function shiftDays(iso: string | null, timed: boolean, days: number): string | null {
  if (!iso) return null;
  if (!timed) return allDayIso(addDaysKey(iso.slice(0, 10), days));
  const clock = at(iso);
  return isoAt(addDaysKey(dayKey(iso), days), clock.getHours(), clock.getMinutes());
}

/**
 * Moves every overdue task to `day` in one step, keeping each task's time and its
 * start-to-due gap. Returns how many moved; the toast offers an exact undo.
 */
export function rescheduleOverdue(day: string): number {
  const late = overdueTasks(getData().tasks);
  if (!late.length) return 0;
  const stamp = nowIso();
  const applied = dispatch(
    ...late.map((t): Command => {
      const days = diffDaysKey(day, dueDay(t)!);
      const dueAt = shiftDays(t.dueAt, t.timed, days);
      // A time already gone today would leave the task overdue straight away, so it becomes
      // simply "due today" (no time). Times still ahead are kept.
      if (t.timed && dueAt && Date.parse(dueAt) <= Date.now()) {
        return { type: "task.update", id: t.id, patch: { dueAt: allDayIso(day), startAt: t.startAt ? allDayIso(addDaysKey(day, diffDaysKey(dayKey(t.startAt), dueDay(t)!))) : null, timed: false }, at: stamp };
      }
      return { type: "task.update", id: t.id, patch: { dueAt, startAt: shiftDays(t.startAt, t.timed, days) }, at: stamp };
    }),
  );
  if (!applied) return 0;
  toast.success(`${late.length} overdue task${late.length === 1 ? "" : "s"} rescheduled`, {
    duration: 8000,
    action: {
      label: "Undo",
      onClick: () => {
        const undoAt = nowIso();
        dispatch(...late.map((t): Command => ({ type: "task.update", id: t.id, patch: { dueAt: t.dueAt, startAt: t.startAt, timed: t.timed }, at: undoAt })));
      },
    },
  });
  return late.length;
}
