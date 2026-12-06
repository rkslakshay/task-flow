import { z } from "zod";
import "./zod-config";
import type { AppData, Task } from "./types";

/**
 * Every data change in TaskFlow is a Command. The client applies it to its view
 * immediately with `applyCommand`, queues it (persisted, so it survives being
 * offline), and the server validates and executes the same command.
 */

const id = z.string().min(8).max(64);
const isoDateTime = z.iso.datetime({ offset: true });
const isoDate = z.iso.date();
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const text = (max: number) => z.string().max(max);

export const recurrenceSchema = z.object({
  freq: z.enum(["daily", "weekly", "monthly", "yearly"]),
  interval: z.number().int().min(1).max(365),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  until: isoDateTime.nullish(),
});

const checklistSchema = z.array(z.object({ id, text: text(500), done: z.boolean() })).max(200);

const taskFields = z.object({
  projectId: id.nullable(),
  categoryId: id.nullable(),
  parentId: id.nullable(),
  title: text(500).trim().min(1),
  description: text(20000),
  status: z.enum(["todo", "in_progress", "in_review", "done"]),
  priority: z.number().int().min(0).max(4),
  startAt: isoDateTime.nullable(),
  dueAt: isoDateTime.nullable(),
  timed: z.boolean(),
  estimateMinutes: z.number().int().min(0).max(100000).nullable(),
  actualMinutes: z.number().int().min(0).max(100000).nullable(),
  recurrence: recurrenceSchema.nullable(),
  reminderMinutes: z.number().int().min(0).max(100000).nullable(),
  position: z.number(),
  inbox: z.boolean(),
  completedAt: isoDateTime.nullable(),
  archivedAt: isoDateTime.nullable(),
  labelIds: z.array(id).max(50),
  checklist: checklistSchema,
});

const projectFields = z.object({
  name: text(200).trim().min(1),
  description: text(5000),
  color,
  icon: text(40),
  deadline: isoDate.nullable(),
  archivedAt: isoDateTime.nullable(),
});

const tagFields = z.object({ name: text(60).trim().min(1), color });

const habitFields = z.object({
  name: text(200).trim().min(1),
  description: text(2000),
  color,
  icon: text(40),
  frequency: z.enum(["daily", "weekly"]),
  weeklyTarget: z.number().int().min(1).max(7),
  reminderTime: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  archivedAt: isoDateTime.nullable(),
});

const goalFields = z.object({
  title: text(300).trim().min(1),
  description: text(5000),
  targetDate: isoDate.nullable(),
  color,
  status: z.enum(["active", "achieved", "dropped"]),
  projectIds: z.array(id).max(100),
});

const milestoneFields = z.object({
  title: text(300).trim().min(1),
  dueDate: isoDate.nullable(),
  doneAt: isoDateTime.nullable(),
  position: z.number().int(),
});

const savedViewSchema = z.object({
  id,
  name: text(60).trim().min(1),
  sort: z.enum(["manual", "priority", "due", "created", "title", "updated"]),
  filters: z.object({
    query: text(200),
    statuses: z.array(z.enum(["todo", "in_progress", "in_review", "done"])).max(4),
    priorities: z.array(z.number().int().min(0).max(4)).max(5),
    projectId: z.string().max(64).nullable(),
    categoryId: id.nullable(),
    labelId: id.nullable(),
    due: z.enum(["any", "overdue", "today", "week", "none"]),
    view: z.enum(["active", "completed", "archived", "all"]),
  }),
});

const settingsPatch = z
  .object({
    theme: z.enum(["dark", "light", "system"]),
    accent: z.enum(["mint", "iris", "ember", "rose", "sky"]),
    timezone: text(80),
    weekStart: z.union([z.literal(0), z.literal(1)]),
    defaultPriority: z.number().int().min(0).max(4),
    workStart: z.string().regex(/^\d{2}:\d{2}$/),
    workEnd: z.string().regex(/^\d{2}:\d{2}$/),
    dayCapacityMinutes: z.number().int().min(30).max(1440),
    defaultEstimateMinutes: z.number().int().min(5).max(480),
    pomodoroWork: z.number().int().min(1).max(180),
    pomodoroShort: z.number().int().min(1).max(60),
    pomodoroLong: z.number().int().min(1).max(120),
    pomodoroLongEvery: z.number().int().min(2).max(12),
    notifyBrowser: z.boolean(),
    notifyDue: z.boolean(),
    notifyOverdue: z.boolean(),
    notifyHabits: z.boolean(),
    notifyFocus: z.boolean(),
    defaultReminderMinutes: z.number().int().min(0).max(10080),
    savedViews: z.array(savedViewSchema).max(30),
    onboardingDismissed: z.boolean(),
  })
  .partial();

export const taskCreateSchema = taskFields.partial().extend({ id, title: taskFields.shape.title, createdAt: isoDateTime });
export const taskPatchSchema = taskFields.partial();

export const commandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("task.create"), data: taskCreateSchema }),
  z.object({ type: z.literal("task.update"), id, patch: taskPatchSchema, at: isoDateTime }),
  z.object({ type: z.literal("task.delete"), id }),
  z.object({ type: z.literal("project.create"), data: projectFields.partial().extend({ id, name: projectFields.shape.name, createdAt: isoDateTime }) }),
  z.object({ type: z.literal("project.update"), id, patch: projectFields.partial() }),
  z.object({ type: z.literal("project.delete"), id }),
  z.object({ type: z.literal("label.create"), data: tagFields.extend({ id }) }),
  z.object({ type: z.literal("label.update"), id, patch: tagFields.partial() }),
  z.object({ type: z.literal("label.delete"), id }),
  z.object({ type: z.literal("category.create"), data: tagFields.extend({ id }) }),
  z.object({ type: z.literal("category.update"), id, patch: tagFields.partial() }),
  z.object({ type: z.literal("category.delete"), id }),
  z.object({ type: z.literal("habit.create"), data: habitFields.partial().extend({ id, name: habitFields.shape.name, createdAt: isoDateTime }) }),
  z.object({ type: z.literal("habit.update"), id, patch: habitFields.partial() }),
  z.object({ type: z.literal("habit.delete"), id }),
  z.object({ type: z.literal("habit.log"), habitId: id, date: isoDate, done: z.boolean() }),
  z.object({
    type: z.literal("focus.create"),
    data: z.object({
      id,
      taskId: id.nullable(),
      kind: z.enum(["pomodoro", "custom"]),
      plannedSeconds: z.number().int().min(0).max(86400),
      actualSeconds: z.number().int().min(0).max(86400),
      completed: z.boolean(),
      startedAt: isoDateTime,
      endedAt: isoDateTime,
    }),
  }),
  z.object({ type: z.literal("goal.create"), data: goalFields.partial().extend({ id, title: goalFields.shape.title, createdAt: isoDateTime }) }),
  z.object({ type: z.literal("goal.update"), id, patch: goalFields.partial() }),
  z.object({ type: z.literal("goal.delete"), id }),
  z.object({ type: z.literal("milestone.create"), data: milestoneFields.partial().extend({ id, goalId: id, title: milestoneFields.shape.title }) }),
  z.object({ type: z.literal("milestone.update"), id, patch: milestoneFields.partial() }),
  z.object({ type: z.literal("milestone.delete"), id }),
  z.object({
    type: z.literal("notification.create"),
    data: z.object({
      id,
      type: z.enum(["reminder", "overdue", "habit", "focus", "system"]),
      title: text(300),
      body: text(1000),
      href: text(300).nullable(),
      dedupeKey: text(200),
      createdAt: isoDateTime,
    }),
  }),
  z.object({ type: z.literal("notification.read"), id, at: isoDateTime }),
  z.object({ type: z.literal("notification.readAll"), at: isoDateTime }),
  z.object({ type: z.literal("notification.delete"), id, at: isoDateTime }),
  z.object({ type: z.literal("notification.clear"), at: isoDateTime }),
  z.object({ type: z.literal("settings.update"), name: text(100).trim().min(1).optional(), settings: settingsPatch.optional() }),
]);

export type Command = z.infer<typeof commandSchema>;
export const commandBatchSchema = z.object({ commands: z.array(commandSchema).min(1).max(100) });

export function newTask(input: { id: string; title: string; createdAt: string } & Partial<Task>): Task {
  return {
    projectId: null,
    categoryId: null,
    parentId: null,
    description: "",
    status: "todo",
    priority: 0,
    startAt: null,
    dueAt: null,
    timed: false,
    estimateMinutes: null,
    actualMinutes: null,
    recurrence: null,
    reminderMinutes: null,
    position: Date.parse(input.createdAt) || 0,
    inbox: false,
    completedAt: null,
    archivedAt: null,
    updatedAt: input.createdAt,
    labelIds: [],
    checklist: [],
    ...input,
  };
}

const patchById = <T extends { id: string }>(list: T[], itemId: string, patch: Partial<T>) =>
  list.map((x) => (x.id === itemId ? { ...x, ...patch } : x));
const without = <T extends { id: string }>(list: T[], itemId: string) => list.filter((x) => x.id !== itemId);

function collectDescendants(tasks: Task[], rootId: string): Set<string> {
  const out = new Set([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const t of tasks) {
      if (t.parentId && out.has(t.parentId) && !out.has(t.id)) {
        out.add(t.id);
        grew = true;
      }
    }
  }
  return out;
}

/**
 * A create whose record already exists is a no-op, as it is on the server. A command can be
 * applied twice: a fresh read from the server may already include a change still queued here.
 */
function alreadyCreated(d: AppData, c: Command): boolean {
  switch (c.type) {
    case "task.create":
      return d.tasks.some((x) => x.id === c.data.id);
    case "project.create":
      return d.projects.some((x) => x.id === c.data.id);
    case "label.create":
      return d.labels.some((x) => x.id === c.data.id);
    case "category.create":
      return d.categories.some((x) => x.id === c.data.id);
    case "habit.create":
      return d.habits.some((x) => x.id === c.data.id);
    case "focus.create":
      return d.focusSessions.some((x) => x.id === c.data.id);
    case "goal.create":
      return d.goals.some((x) => x.id === c.data.id);
    case "milestone.create":
      return d.goals.some((g) => g.milestones.some((m) => m.id === c.data.id));
    case "notification.create":
      return d.notifications.some((n) => n.dedupeKey === c.data.dedupeKey || n.id === c.data.id);
    default:
      return false;
  }
}

/** Pure mirror of the server's command execution, used for optimistic and offline views. */
export function applyCommand(d: AppData, c: Command): AppData {
  if (alreadyCreated(d, c)) return d;
  switch (c.type) {
    case "task.create":
      if (d.tasks.some((t) => t.id === c.data.id)) return d;
      return { ...d, tasks: [...d.tasks, newTask(c.data as never)] };
    case "task.update":
      return { ...d, tasks: patchById(d.tasks, c.id, { ...c.patch, updatedAt: c.at } as Partial<Task>) };
    case "task.delete": {
      const gone = collectDescendants(d.tasks, c.id);
      return {
        ...d,
        tasks: d.tasks.filter((t) => !gone.has(t.id)),
        focusSessions: d.focusSessions.map((f) => (f.taskId && gone.has(f.taskId) ? { ...f, taskId: null } : f)),
      };
    }
    case "project.create":
      return { ...d, projects: [...d.projects, { description: "", color: "#a65d45", icon: "folder", deadline: null, archivedAt: null, ...c.data }] };
    case "project.update":
      return { ...d, projects: patchById(d.projects, c.id, c.patch) };
    case "project.delete":
      return {
        ...d,
        projects: without(d.projects, c.id),
        tasks: d.tasks.map((t) => (t.projectId === c.id ? { ...t, projectId: null } : t)),
        goals: d.goals.map((g) => ({ ...g, projectIds: g.projectIds.filter((p) => p !== c.id) })),
      };
    case "label.create":
      return { ...d, labels: [...d.labels, c.data] };
    case "label.update":
      return { ...d, labels: patchById(d.labels, c.id, c.patch) };
    case "label.delete":
      return { ...d, labels: without(d.labels, c.id), tasks: d.tasks.map((t) => ({ ...t, labelIds: t.labelIds.filter((l) => l !== c.id) })) };
    case "category.create":
      return { ...d, categories: [...d.categories, c.data] };
    case "category.update":
      return { ...d, categories: patchById(d.categories, c.id, c.patch) };
    case "category.delete":
      return { ...d, categories: without(d.categories, c.id), tasks: d.tasks.map((t) => (t.categoryId === c.id ? { ...t, categoryId: null } : t)) };
    case "habit.create":
      return {
        ...d,
        habits: [...d.habits, { description: "", color: "#a65d45", icon: "repeat", frequency: "daily", weeklyTarget: 1, reminderTime: null, archivedAt: null, ...c.data }],
      };
    case "habit.update":
      return { ...d, habits: patchById(d.habits, c.id, c.patch) };
    case "habit.delete":
      return { ...d, habits: without(d.habits, c.id), habitLogs: d.habitLogs.filter((l) => l.habitId !== c.id) };
    case "habit.log": {
      const rest = d.habitLogs.filter((l) => !(l.habitId === c.habitId && l.date === c.date));
      return { ...d, habitLogs: c.done ? [...rest, { habitId: c.habitId, date: c.date }] : rest };
    }
    case "focus.create":
      return { ...d, focusSessions: [...d.focusSessions, c.data] };
    case "goal.create":
      return {
        ...d,
        goals: [...d.goals, { description: "", targetDate: null, color: "#a65d45", status: "active", projectIds: [], milestones: [], ...c.data }],
      };
    case "goal.update":
      return { ...d, goals: patchById(d.goals, c.id, c.patch) };
    case "goal.delete":
      return { ...d, goals: without(d.goals, c.id) };
    case "milestone.create":
      return {
        ...d,
        goals: d.goals.map((g) =>
          g.id === c.data.goalId
            ? { ...g, milestones: [...g.milestones, { dueDate: null, doneAt: null, position: g.milestones.length, ...c.data }] }
            : g,
        ),
      };
    case "milestone.update":
      return { ...d, goals: d.goals.map((g) => ({ ...g, milestones: patchById(g.milestones, c.id, c.patch) })) };
    case "milestone.delete":
      return { ...d, goals: d.goals.map((g) => ({ ...g, milestones: without(g.milestones, c.id) })) };
    case "notification.create":
      if (d.notifications.some((n) => n.dedupeKey === c.data.dedupeKey)) return d;
      return { ...d, notifications: [{ ...c.data, readAt: null, dismissedAt: null }, ...d.notifications] };
    case "notification.read":
      return { ...d, notifications: patchById(d.notifications, c.id, { readAt: c.at }) };
    case "notification.readAll":
      return { ...d, notifications: d.notifications.map((n) => (n.readAt ? n : { ...n, readAt: c.at })) };
    case "notification.delete":
      return { ...d, notifications: patchById(d.notifications, c.id, { dismissedAt: c.at, readAt: c.at }) };
    case "notification.clear":
      return { ...d, notifications: d.notifications.map((n) => (n.dismissedAt ? n : { ...n, dismissedAt: c.at, readAt: n.readAt ?? c.at })) };
    case "settings.update":
      return {
        ...d,
        user: { ...d.user, name: c.name ?? d.user.name, settings: { ...d.user.settings, ...c.settings } },
      };
  }
}
