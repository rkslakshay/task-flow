import { sql } from "drizzle-orm";
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from "drizzle-orm/sqlite-core";

/** All timestamps are ISO-8601 UTC strings; calendar days are "YYYY-MM-DD". Portable to PostgreSQL. */
const nowIso = sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;
const createdAt = () => text("created_at").notNull().default(nowIso);
const updatedAt = () => text("updated_at").notNull().default(nowIso);

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  recoveryHash: text("recovery_hash").notNull(),
  settings: text("settings", { mode: "json" }).notNull().$type<Record<string, unknown>>().default({}),
  /** Increases with every applied change, so devices can ask "anything new?" without downloading everything. */
  dataVersion: integer("data_version").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const sessions = sqliteTable(
  "sessions",
  {
    /** SHA-256 of the cookie token; the raw token is never stored. */
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: text("expires_at").notNull(),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const loginAttempts = sqliteTable("login_attempts", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  windowStart: text("window_start").notNull(),
});

export const projects = sqliteTable(
  "projects",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    color: text("color").notNull().default("#2dd4bf"),
    icon: text("icon").notNull().default("folder"),
    deadline: text("deadline"),
    archivedAt: text("archived_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("projects_user_idx").on(t.userId)],
);

export const categories = sqliteTable(
  "categories",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull().default("#94a3b8"),
  },
  (t) => [index("categories_user_idx").on(t.userId)],
);

export const labels = sqliteTable(
  "labels",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull().default("#94a3b8"),
  },
  (t) => [index("labels_user_idx").on(t.userId)],
);

export const tasks = sqliteTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    projectId: text("project_id").references(() => projects.id, { onDelete: "set null" }),
    categoryId: text("category_id").references(() => categories.id, { onDelete: "set null" }),
    /** Subtasks are tasks with a parent. */
    parentId: text("parent_id").references((): AnySQLiteColumn => tasks.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    status: text("status", { enum: ["todo", "in_progress", "in_review", "done"] }).notNull().default("todo"),
    priority: integer("priority").notNull().default(0),
    startAt: text("start_at"),
    dueAt: text("due_at"),
    /** False means startAt/dueAt are date-only (all-day). */
    timed: integer("timed", { mode: "boolean" }).notNull().default(false),
    estimateMinutes: integer("estimate_minutes"),
    actualMinutes: integer("actual_minutes"),
    recurrence: text("recurrence", { mode: "json" }).$type<Record<string, unknown> | null>(),
    reminderMinutes: integer("reminder_minutes"),
    position: real("position").notNull().default(0),
    inbox: integer("inbox", { mode: "boolean" }).notNull().default(false),
    completedAt: text("completed_at"),
    archivedAt: text("archived_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("tasks_user_idx").on(t.userId),
    index("tasks_user_due_idx").on(t.userId, t.dueAt),
    index("tasks_project_idx").on(t.projectId),
    index("tasks_parent_idx").on(t.parentId),
  ],
);

export const taskLabels = sqliteTable(
  "task_labels",
  {
    taskId: text("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    labelId: text("label_id").notNull().references(() => labels.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.labelId] }), index("task_labels_label_idx").on(t.labelId)],
);

export const checklistItems = sqliteTable(
  "checklist_items",
  {
    id: text("id").primaryKey(),
    taskId: text("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    done: integer("done", { mode: "boolean" }).notNull().default(false),
    position: integer("position").notNull().default(0),
  },
  (t) => [index("checklist_task_idx").on(t.taskId)],
);

export const habits = sqliteTable(
  "habits",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    color: text("color").notNull().default("#2dd4bf"),
    icon: text("icon").notNull().default("repeat"),
    frequency: text("frequency", { enum: ["daily", "weekly"] }).notNull().default("daily"),
    /** Completions required per week for weekly habits. */
    weeklyTarget: integer("weekly_target").notNull().default(1),
    reminderTime: text("reminder_time"),
    archivedAt: text("archived_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("habits_user_idx").on(t.userId)],
);

export const habitLogs = sqliteTable(
  "habit_logs",
  {
    habitId: text("habit_id").notNull().references(() => habits.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
  },
  (t) => [primaryKey({ columns: [t.habitId, t.date] })],
);

export const focusSessions = sqliteTable(
  "focus_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    taskId: text("task_id").references(() => tasks.id, { onDelete: "set null" }),
    kind: text("kind", { enum: ["pomodoro", "custom"] }).notNull().default("pomodoro"),
    plannedSeconds: integer("planned_seconds").notNull(),
    actualSeconds: integer("actual_seconds").notNull(),
    completed: integer("completed", { mode: "boolean" }).notNull().default(false),
    startedAt: text("started_at").notNull(),
    endedAt: text("ended_at").notNull(),
  },
  (t) => [index("focus_user_idx").on(t.userId, t.startedAt)],
);

export const goals = sqliteTable(
  "goals",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    targetDate: text("target_date"),
    color: text("color").notNull().default("#2dd4bf"),
    status: text("status", { enum: ["active", "achieved", "dropped"] }).notNull().default("active"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("goals_user_idx").on(t.userId)],
);

export const milestones = sqliteTable(
  "milestones",
  {
    id: text("id").primaryKey(),
    goalId: text("goal_id").notNull().references(() => goals.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    dueDate: text("due_date"),
    doneAt: text("done_at"),
    position: integer("position").notNull().default(0),
  },
  (t) => [index("milestones_goal_idx").on(t.goalId)],
);

export const goalProjects = sqliteTable(
  "goal_projects",
  {
    goalId: text("goal_id").notNull().references(() => goals.id, { onDelete: "cascade" }),
    projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.goalId, t.projectId] })],
);

export const notifications = sqliteTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    type: text("type", { enum: ["reminder", "overdue", "habit", "focus", "system"] }).notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    href: text("href"),
    /** Prevents the same reminder firing twice, across tabs and devices. */
    dedupeKey: text("dedupe_key").notNull(),
    readAt: text("read_at"),
    /** Soft-deleted: keeps the dedupe key so a dismissed reminder cannot fire again. */
    dismissedAt: text("dismissed_at"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("notifications_dedupe_idx").on(t.userId, t.dedupeKey), index("notifications_user_idx").on(t.userId, t.createdAt)],
);

export const activity = sqliteTable(
  "activity",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    verb: text("verb").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    title: text("title").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("activity_user_idx").on(t.userId, t.createdAt)],
);
