import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { schema as s, type DB } from "@/db";
import type { Command } from "@/lib/commands";
import { DEFAULT_SETTINGS, type AppData, type Recurrence, type Settings } from "@/lib/types";
import type { SessionUser } from "./auth";
import { HttpError } from "./api";

type Tx = Pick<DB, "select" | "insert" | "update" | "delete">;

const nowIso = () => new Date().toISOString();
const pick = <T extends object>(o: T, ...keys: (keyof T)[]) => {
  const out = { ...o };
  for (const k of keys) delete out[k];
  return out;
};

async function assertOwned(db: Tx, table: typeof s.projects | typeof s.categories | typeof s.labels | typeof s.tasks | typeof s.habits | typeof s.goals, userId: string, ids: (string | null | undefined)[]) {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return;
  const rows = await db.select({ id: table.id }).from(table).where(and(eq(table.userId, userId), inArray(table.id, wanted)));
  if (rows.length !== wanted.length) throw new HttpError(404, "Referenced item not found");
}

async function log(db: Tx, userId: string, verb: string, entity: string, entityId: string | null, title: string) {
  await db.insert(s.activity).values({ id: randomUUID(), userId, verb, entity, entityId, title: title.slice(0, 300), createdAt: nowIso() });
}

async function replaceChecklist(db: Tx, taskId: string, items: { id: string; text: string; done: boolean }[]) {
  await db.delete(s.checklistItems).where(eq(s.checklistItems.taskId, taskId));
  if (!items.length) return;
  // Keep the client's ids so its copy matches the database exactly. An id already used by
  // another task (only possible with a hand-made request) gets a fresh one, never dropped.
  const ids = [...new Set(items.map((c) => c.id))];
  const taken = new Set((await db.select({ id: s.checklistItems.id }).from(s.checklistItems).where(inArray(s.checklistItems.id, ids))).map((r) => r.id));
  const used = new Set<string>();
  await db.insert(s.checklistItems).values(
    items.map((c, position) => {
      const id = taken.has(c.id) || used.has(c.id) ? randomUUID() : c.id;
      used.add(id);
      return { id, taskId, text: c.text, done: c.done, position };
    }),
  );
}

/** Marks that this account's data changed; devices compare it to skip needless downloads. */
export async function bumpVersion(db: Tx, userId: string) {
  await db.update(s.users).set({ dataVersion: sql`${s.users.dataVersion} + 1` }).where(eq(s.users.id, userId));
}

async function replaceLabels(db: Tx, taskId: string, labelIds: string[]) {
  await db.delete(s.taskLabels).where(eq(s.taskLabels.taskId, taskId));
  if (labelIds.length) await db.insert(s.taskLabels).values([...new Set(labelIds)].map((labelId) => ({ taskId, labelId }))).onConflictDoNothing();
}

async function ownedMilestone(db: Tx, userId: string, id: string) {
  const row = (
    await db
      .select({ id: s.milestones.id, title: s.milestones.title })
      .from(s.milestones)
      .innerJoin(s.goals, eq(s.milestones.goalId, s.goals.id))
      .where(and(eq(s.milestones.id, id), eq(s.goals.userId, userId)))
      .limit(1)
  )[0];
  return row;
}

/** Executes one validated command, scoped to `userId`. Every statement filters by owner. */
export async function executeCommand(db: Tx, userId: string, c: Command, opts: { silent?: boolean } = {}): Promise<void> {
  const activity = opts.silent ? async () => {} : (verb: string, entity: string, id: string | null, title: string) => log(db, userId, verb, entity, id, title);

  switch (c.type) {
    case "task.create": {
      const { labelIds = [], checklist = [], ...data } = c.data;
      await assertOwned(db, s.projects, userId, [data.projectId]);
      await assertOwned(db, s.categories, userId, [data.categoryId]);
      await assertOwned(db, s.tasks, userId, [data.parentId]);
      await assertOwned(db, s.labels, userId, labelIds);
      const inserted = await db
        .insert(s.tasks)
        .values({ ...data, userId, updatedAt: data.createdAt, position: data.position ?? Date.parse(data.createdAt) })
        .onConflictDoNothing()
        .returning({ id: s.tasks.id });
      if (inserted.length) {
        await replaceLabels(db, data.id, labelIds);
        await replaceChecklist(db, data.id, checklist);
        if (!data.parentId) await activity("created", "task", data.id, data.title);
      }
      return;
    }
    case "task.update": {
      const { labelIds, checklist, ...patch } = c.patch;
      const existing = (await db.select({ id: s.tasks.id, title: s.tasks.title, status: s.tasks.status, parentId: s.tasks.parentId, archivedAt: s.tasks.archivedAt }).from(s.tasks).where(and(eq(s.tasks.id, c.id), eq(s.tasks.userId, userId))).limit(1))[0];
      if (!existing) return; // already deleted elsewhere: an update to it has nothing to do
      await assertOwned(db, s.projects, userId, [patch.projectId]);
      await assertOwned(db, s.categories, userId, [patch.categoryId]);
      if (patch.parentId === c.id) throw new HttpError(400, "A task cannot be its own parent");
      await assertOwned(db, s.tasks, userId, [patch.parentId]);
      if (labelIds) await assertOwned(db, s.labels, userId, labelIds);
      await db.update(s.tasks).set({ ...patch, updatedAt: c.at }).where(and(eq(s.tasks.id, c.id), eq(s.tasks.userId, userId)));
      if (labelIds) await replaceLabels(db, c.id, labelIds);
      if (checklist) await replaceChecklist(db, c.id, checklist);
      if (!existing.parentId) {
        const title = patch.title ?? existing.title;
        if (patch.status === "done" && existing.status !== "done") await activity("completed", "task", c.id, title);
        else if (patch.status && patch.status !== "done" && existing.status === "done") await activity("reopened", "task", c.id, title);
        if (patch.archivedAt && !existing.archivedAt) await activity("archived", "task", c.id, title);
        if (patch.archivedAt === null && existing.archivedAt) await activity("restored", "task", c.id, title);
      }
      return;
    }
    case "task.delete": {
      const existing = (await db.select({ title: s.tasks.title, parentId: s.tasks.parentId }).from(s.tasks).where(and(eq(s.tasks.id, c.id), eq(s.tasks.userId, userId))).limit(1))[0];
      if (!existing) return;
      await db.delete(s.tasks).where(and(eq(s.tasks.id, c.id), eq(s.tasks.userId, userId)));
      if (!existing.parentId) await activity("deleted", "task", null, existing.title);
      return;
    }
    case "project.create": {
      const inserted = await db.insert(s.projects).values({ ...c.data, userId }).onConflictDoNothing().returning({ id: s.projects.id });
      if (inserted.length) await activity("created", "project", c.data.id, c.data.name);
      return;
    }
    case "project.update":
      await db.update(s.projects).set({ ...c.patch, updatedAt: nowIso() }).where(and(eq(s.projects.id, c.id), eq(s.projects.userId, userId)));
      return;
    case "project.delete": {
      const del = await db.delete(s.projects).where(and(eq(s.projects.id, c.id), eq(s.projects.userId, userId))).returning({ name: s.projects.name });
      if (del[0]) await activity("deleted", "project", null, del[0].name);
      return;
    }
    case "label.create":
      await db.insert(s.labels).values({ ...c.data, userId }).onConflictDoNothing();
      return;
    case "label.update":
      await db.update(s.labels).set(c.patch).where(and(eq(s.labels.id, c.id), eq(s.labels.userId, userId)));
      return;
    case "label.delete":
      await db.delete(s.labels).where(and(eq(s.labels.id, c.id), eq(s.labels.userId, userId)));
      return;
    case "category.create":
      await db.insert(s.categories).values({ ...c.data, userId }).onConflictDoNothing();
      return;
    case "category.update":
      await db.update(s.categories).set(c.patch).where(and(eq(s.categories.id, c.id), eq(s.categories.userId, userId)));
      return;
    case "category.delete":
      await db.delete(s.categories).where(and(eq(s.categories.id, c.id), eq(s.categories.userId, userId)));
      return;
    case "habit.create": {
      const inserted = await db.insert(s.habits).values({ ...c.data, userId }).onConflictDoNothing().returning({ id: s.habits.id });
      if (inserted.length) await activity("created", "habit", c.data.id, c.data.name);
      return;
    }
    case "habit.update":
      await db.update(s.habits).set({ ...c.patch, updatedAt: nowIso() }).where(and(eq(s.habits.id, c.id), eq(s.habits.userId, userId)));
      return;
    case "habit.delete":
      await db.delete(s.habits).where(and(eq(s.habits.id, c.id), eq(s.habits.userId, userId)));
      return;
    case "habit.log": {
      const habit = (await db.select({ name: s.habits.name }).from(s.habits).where(and(eq(s.habits.id, c.habitId), eq(s.habits.userId, userId))).limit(1))[0];
      if (!habit) return;
      if (c.done) {
        const inserted = await db.insert(s.habitLogs).values({ habitId: c.habitId, date: c.date }).onConflictDoNothing().returning({ d: s.habitLogs.date });
        if (inserted.length) await activity("checked in", "habit", c.habitId, habit.name);
      } else {
        await db.delete(s.habitLogs).where(and(eq(s.habitLogs.habitId, c.habitId), eq(s.habitLogs.date, c.date)));
      }
      return;
    }
    case "focus.create": {
      // A task deleted while offline should not lose the time that was tracked.
      const task = c.data.taskId ? (await db.select({ id: s.tasks.id, title: s.tasks.title }).from(s.tasks).where(and(eq(s.tasks.id, c.data.taskId), eq(s.tasks.userId, userId))).limit(1))[0] : null;
      const inserted = await db.insert(s.focusSessions).values({ ...c.data, taskId: task?.id ?? null, userId }).onConflictDoNothing().returning({ id: s.focusSessions.id });
      if (inserted.length && c.data.completed) {
        if (task) await activity("focused on", "focus", task.id, task.title);
        else await activity("completed", "focus", null, `a ${Math.round(c.data.actualSeconds / 60)} minute focus session`);
      }
      return;
    }
    case "goal.create": {
      const { projectIds = [], ...data } = c.data;
      await assertOwned(db, s.projects, userId, projectIds);
      const inserted = await db.insert(s.goals).values({ ...data, userId }).onConflictDoNothing().returning({ id: s.goals.id });
      if (inserted.length) {
        if (projectIds.length) await db.insert(s.goalProjects).values(projectIds.map((projectId) => ({ goalId: data.id, projectId }))).onConflictDoNothing();
        await activity("created", "goal", data.id, data.title);
      }
      return;
    }
    case "goal.update": {
      const { projectIds, ...patch } = c.patch;
      const existing = (await db.select({ title: s.goals.title, status: s.goals.status }).from(s.goals).where(and(eq(s.goals.id, c.id), eq(s.goals.userId, userId))).limit(1))[0];
      if (!existing) return;
      if (projectIds) await assertOwned(db, s.projects, userId, projectIds);
      if (Object.keys(patch).length) await db.update(s.goals).set({ ...patch, updatedAt: nowIso() }).where(eq(s.goals.id, c.id));
      if (projectIds) {
        await db.delete(s.goalProjects).where(eq(s.goalProjects.goalId, c.id));
        if (projectIds.length) await db.insert(s.goalProjects).values([...new Set(projectIds)].map((projectId) => ({ goalId: c.id, projectId })));
      }
      if (patch.status === "achieved" && existing.status !== "achieved") await activity("achieved", "goal", c.id, patch.title ?? existing.title);
      return;
    }
    case "goal.delete":
      await db.delete(s.goals).where(and(eq(s.goals.id, c.id), eq(s.goals.userId, userId)));
      return;
    case "milestone.create":
      await assertOwned(db, s.goals, userId, [c.data.goalId]);
      await db.insert(s.milestones).values(c.data).onConflictDoNothing();
      return;
    case "milestone.update": {
      const m = await ownedMilestone(db, userId, c.id);
      if (!m) return;
      await db.update(s.milestones).set(c.patch).where(eq(s.milestones.id, c.id));
      if (c.patch.doneAt) await activity("reached", "milestone", c.id, c.patch.title ?? m.title);
      return;
    }
    case "milestone.delete": {
      if (await ownedMilestone(db, userId, c.id)) await db.delete(s.milestones).where(eq(s.milestones.id, c.id));
      return;
    }
    case "notification.create":
      await db.insert(s.notifications).values({ ...c.data, userId }).onConflictDoNothing();
      return;
    case "notification.read":
      await db.update(s.notifications).set({ readAt: c.at }).where(and(eq(s.notifications.id, c.id), eq(s.notifications.userId, userId)));
      return;
    case "notification.readAll":
      await db.update(s.notifications).set({ readAt: c.at }).where(and(eq(s.notifications.userId, userId), isNull(s.notifications.readAt)));
      return;
    case "notification.delete":
      await db.update(s.notifications).set({ dismissedAt: c.at, readAt: c.at }).where(and(eq(s.notifications.id, c.id), eq(s.notifications.userId, userId)));
      return;
    case "notification.clear":
      await db.update(s.notifications).set({ dismissedAt: c.at }).where(and(eq(s.notifications.userId, userId), isNull(s.notifications.dismissedAt)));
      return;
    case "settings.update": {
      const u = (await db.select({ settings: s.users.settings }).from(s.users).where(eq(s.users.id, userId)).limit(1))[0];
      if (!u) return;
      await db
        .update(s.users)
        .set({ ...(c.name ? { name: c.name } : {}), settings: { ...u.settings, ...c.settings }, updatedAt: nowIso() })
        .where(eq(s.users.id, userId));
      return;
    }
  }
}

export const toProfile = (u: SessionUser) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  createdAt: u.createdAt,
  settings: { ...DEFAULT_SETTINGS, ...(u.settings as Partial<Settings>) },
});

/** The complete view of one user's data. Passwords and session data are never included. */
export async function getSnapshot(db: DB, user: SessionUser): Promise<AppData> {
  const uid = user.id;
  const [projects, categories, labels, tasks, labelRows, checklistRows, habits, habitLogs, focusSessions, goals, milestones, goalProjectRows, notifications, activity] = await Promise.all([
    db.select().from(s.projects).where(eq(s.projects.userId, uid)),
    db.select().from(s.categories).where(eq(s.categories.userId, uid)),
    db.select().from(s.labels).where(eq(s.labels.userId, uid)),
    db.select().from(s.tasks).where(eq(s.tasks.userId, uid)),
    db.select({ taskId: s.taskLabels.taskId, labelId: s.taskLabels.labelId }).from(s.taskLabels).innerJoin(s.tasks, eq(s.taskLabels.taskId, s.tasks.id)).where(eq(s.tasks.userId, uid)),
    db.select({ id: s.checklistItems.id, taskId: s.checklistItems.taskId, text: s.checklistItems.text, done: s.checklistItems.done, position: s.checklistItems.position }).from(s.checklistItems).innerJoin(s.tasks, eq(s.checklistItems.taskId, s.tasks.id)).where(eq(s.tasks.userId, uid)),
    db.select().from(s.habits).where(eq(s.habits.userId, uid)),
    db.select({ habitId: s.habitLogs.habitId, date: s.habitLogs.date }).from(s.habitLogs).innerJoin(s.habits, eq(s.habitLogs.habitId, s.habits.id)).where(eq(s.habits.userId, uid)),
    db.select().from(s.focusSessions).where(eq(s.focusSessions.userId, uid)),
    db.select().from(s.goals).where(eq(s.goals.userId, uid)),
    db.select({ id: s.milestones.id, goalId: s.milestones.goalId, title: s.milestones.title, dueDate: s.milestones.dueDate, doneAt: s.milestones.doneAt, position: s.milestones.position }).from(s.milestones).innerJoin(s.goals, eq(s.milestones.goalId, s.goals.id)).where(eq(s.goals.userId, uid)),
    db.select({ goalId: s.goalProjects.goalId, projectId: s.goalProjects.projectId }).from(s.goalProjects).innerJoin(s.goals, eq(s.goalProjects.goalId, s.goals.id)).where(eq(s.goals.userId, uid)),
    db.select().from(s.notifications).where(eq(s.notifications.userId, uid)).orderBy(desc(s.notifications.createdAt)).limit(500),
    db.select().from(s.activity).where(eq(s.activity.userId, uid)).orderBy(desc(s.activity.createdAt)).limit(100),
  ]);

  const labelMap = new Map<string, string[]>();
  for (const r of labelRows) labelMap.set(r.taskId, [...(labelMap.get(r.taskId) ?? []), r.labelId]);
  const checklistMap = new Map<string, typeof checklistRows>();
  for (const r of [...checklistRows].sort((a, b) => a.position - b.position)) checklistMap.set(r.taskId, [...(checklistMap.get(r.taskId) ?? []), r]);
  const msMap = new Map<string, typeof milestones>();
  for (const m of [...milestones].sort((a, b) => a.position - b.position)) msMap.set(m.goalId, [...(msMap.get(m.goalId) ?? []), m]);
  const gpMap = new Map<string, string[]>();
  for (const r of goalProjectRows) gpMap.set(r.goalId, [...(gpMap.get(r.goalId) ?? []), r.projectId]);

  return {
    user: toProfile(user),
    version: user.dataVersion,
    projects: projects.map((p) => pick(p, "userId", "updatedAt")),
    categories: categories.map((c) => pick(c, "userId")),
    labels: labels.map((l) => pick(l, "userId")),
    tasks: tasks.map((t) => ({
      ...pick(t, "userId"),
      recurrence: (t.recurrence as Recurrence | null) ?? null,
      labelIds: labelMap.get(t.id) ?? [],
      checklist: (checklistMap.get(t.id) ?? []).map((c) => ({ id: c.id, text: c.text, done: c.done })),
    })),
    habits: habits.map((h) => pick(h, "userId", "updatedAt")),
    habitLogs,
    focusSessions: focusSessions.map((f) => pick(f, "userId")),
    goals: goals.map((g) => ({
      ...pick(g, "userId", "updatedAt"),
      projectIds: gpMap.get(g.id) ?? [],
      milestones: msMap.get(g.id) ?? [],
    })),
    notifications: notifications.map((n) => pick(n, "userId")),
    activity: activity.map((a) => pick(a, "userId")),
  };
}

/** Removes everything a user owns except the account itself. */
export async function wipeUserData(db: Tx, userId: string) {
  await db.delete(s.goals).where(eq(s.goals.userId, userId));
  await db.delete(s.habits).where(eq(s.habits.userId, userId));
  await db.delete(s.focusSessions).where(eq(s.focusSessions.userId, userId));
  await db.delete(s.tasks).where(eq(s.tasks.userId, userId));
  await db.delete(s.projects).where(eq(s.projects.userId, userId));
  await db.delete(s.labels).where(eq(s.labels.userId, userId));
  await db.delete(s.categories).where(eq(s.categories.userId, userId));
  await db.delete(s.notifications).where(eq(s.notifications.userId, userId));
  await db.delete(s.activity).where(eq(s.activity.userId, userId));
}
