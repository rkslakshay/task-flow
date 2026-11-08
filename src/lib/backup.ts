import { commandSchema, type Command } from "./commands";
import type { AppData, Task } from "./types";

export const BACKUP_FORMAT = "taskflow-backup";
export const BACKUP_VERSION = 1;

export type Backup = { format: typeof BACKUP_FORMAT; version: number; exportedAt: string; userId: string; data: Omit<AppData, "user" | "activity" | "version"> & { settings?: Record<string, unknown> } };

export function isBackup(v: unknown): v is Backup {
  const b = v as Backup;
  return !!b && b.format === BACKUP_FORMAT && typeof b.version === "number" && b.version <= BACKUP_VERSION && !!b.data && Array.isArray(b.data.tasks);
}

/**
 * Turns a backup into the same validated commands the app uses at runtime, so an
 * imported file passes exactly the checks normal edits do. When a file came from
 * another account, every id is replaced so it cannot collide with existing rows.
 */
export function backupToCommands(b: Backup, opts: { remapIds: boolean; newId: () => string }): Command[] {
  const map = new Map<string, string>();
  const id = (v: string) => {
    if (!opts.remapIds) return v;
    if (!map.has(v)) map.set(v, opts.newId());
    return map.get(v)!;
  };
  const opt = (v: string | null | undefined) => (v ? id(v) : null);
  const d = b.data;
  const out: unknown[] = [];

  for (const l of d.labels ?? []) out.push({ type: "label.create", data: { id: id(l.id), name: l.name, color: l.color } });
  for (const c of d.categories ?? []) out.push({ type: "category.create", data: { id: id(c.id), name: c.name, color: c.color } });
  for (const p of d.projects ?? []) {
    out.push({ type: "project.create", data: { id: id(p.id), name: p.name, description: p.description, color: p.color, icon: p.icon, deadline: p.deadline, archivedAt: p.archivedAt, createdAt: p.createdAt } });
  }

  // Parents must exist before their subtasks.
  const seen = new Set<string>();
  const ordered: Task[] = [];
  const byId = new Map(d.tasks.map((t) => [t.id, t]));
  const visit = (t: Task) => {
    if (seen.has(t.id)) return;
    seen.add(t.id);
    const parent = t.parentId ? byId.get(t.parentId) : undefined;
    if (parent) visit(parent);
    ordered.push(t);
  };
  d.tasks.forEach(visit);
  for (const t of ordered) {
    out.push({
      type: "task.create",
      data: {
        id: id(t.id),
        createdAt: t.createdAt,
        projectId: opt(t.projectId),
        categoryId: opt(t.categoryId),
        parentId: t.parentId && byId.has(t.parentId) ? id(t.parentId) : null,
        title: t.title,
        description: t.description,
        status: t.status,
        priority: t.priority,
        startAt: t.startAt,
        dueAt: t.dueAt,
        timed: t.timed,
        estimateMinutes: t.estimateMinutes,
        actualMinutes: t.actualMinutes,
        recurrence: t.recurrence,
        reminderMinutes: t.reminderMinutes,
        position: t.position,
        inbox: t.inbox,
        completedAt: t.completedAt,
        archivedAt: t.archivedAt,
        labelIds: t.labelIds.map(id),
        checklist: t.checklist,
      },
    });
  }

  for (const h of d.habits ?? []) {
    out.push({ type: "habit.create", data: { id: id(h.id), name: h.name, description: h.description, color: h.color, icon: h.icon, frequency: h.frequency, weeklyTarget: h.weeklyTarget, reminderTime: h.reminderTime, archivedAt: h.archivedAt, createdAt: h.createdAt } });
  }
  for (const l of d.habitLogs ?? []) out.push({ type: "habit.log", habitId: id(l.habitId), date: l.date, done: true });
  for (const f of d.focusSessions ?? []) {
    out.push({ type: "focus.create", data: { id: id(f.id), taskId: opt(f.taskId), kind: f.kind, plannedSeconds: f.plannedSeconds, actualSeconds: f.actualSeconds, completed: f.completed, startedAt: f.startedAt, endedAt: f.endedAt } });
  }
  for (const g of d.goals ?? []) {
    out.push({ type: "goal.create", data: { id: id(g.id), title: g.title, description: g.description, targetDate: g.targetDate, color: g.color, status: g.status, projectIds: g.projectIds.map(id), createdAt: g.createdAt } });
    for (const m of g.milestones ?? []) {
      out.push({ type: "milestone.create", data: { id: id(m.id), goalId: id(g.id), title: m.title, dueDate: m.dueDate, doneAt: m.doneAt, position: m.position } });
    }
  }
  return out.map((c) => commandSchema.parse(c));
}
