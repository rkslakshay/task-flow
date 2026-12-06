import { and, eq, inArray } from "drizzle-orm";
import { schema as s, type DB } from "@/db";

/**
 * Explicit versions of the schema's ON DELETE CASCADE / SET NULL rules.
 *
 * SQLite only enforces foreign keys when a connection turns them on, and Turso leaves them off
 * by default. These functions remove or detach every dependent row themselves, so deletes are
 * complete on any database; where foreign keys are enforced (local SQLite) they simply find
 * nothing left for the database to cascade. Every function checks ownership first and must run
 * inside the caller's transaction, so a failure leaves nothing half-deleted.
 */

export type Tx = Pick<DB, "select" | "insert" | "update" | "delete">;

/** The task and every subtask below it, at any depth, limited to this user's tasks. */
async function taskTree(db: Tx, userId: string, rootId: string): Promise<string[]> {
  const root = await db.select({ id: s.tasks.id }).from(s.tasks).where(and(eq(s.tasks.id, rootId), eq(s.tasks.userId, userId))).limit(1);
  if (!root.length) return [];
  const all = [rootId];
  for (let frontier = [rootId]; frontier.length; ) {
    const children = await db.select({ id: s.tasks.id }).from(s.tasks).where(and(eq(s.tasks.userId, userId), inArray(s.tasks.parentId, frontier)));
    frontier = children.map((c) => c.id).filter((id) => !all.includes(id));
    all.push(...frontier);
  }
  return all;
}

/** Deletes a task with its subtasks, checklists and label links; focus sessions keep their time but lose the link. */
export async function deleteTaskTree(db: Tx, userId: string, taskId: string): Promise<boolean> {
  const ids = await taskTree(db, userId, taskId);
  if (!ids.length) return false;
  await db.update(s.focusSessions).set({ taskId: null }).where(and(eq(s.focusSessions.userId, userId), inArray(s.focusSessions.taskId, ids)));
  await db.delete(s.checklistItems).where(inArray(s.checklistItems.taskId, ids));
  await db.delete(s.taskLabels).where(inArray(s.taskLabels.taskId, ids));
  await db.delete(s.tasks).where(and(eq(s.tasks.userId, userId), inArray(s.tasks.id, ids)));
  return true;
}

/** Deletes a project. Its tasks stay, without a project; goals stop tracking it. Returns its name. */
export async function deleteProject(db: Tx, userId: string, projectId: string): Promise<string | null> {
  const [project] = await db.select({ name: s.projects.name }).from(s.projects).where(and(eq(s.projects.id, projectId), eq(s.projects.userId, userId))).limit(1);
  if (!project) return null;
  await db.update(s.tasks).set({ projectId: null }).where(and(eq(s.tasks.userId, userId), eq(s.tasks.projectId, projectId)));
  await db.delete(s.goalProjects).where(eq(s.goalProjects.projectId, projectId));
  await db.delete(s.projects).where(and(eq(s.projects.id, projectId), eq(s.projects.userId, userId)));
  return project.name;
}

/** Deletes a category; its tasks stay, uncategorised. */
export async function deleteCategory(db: Tx, userId: string, categoryId: string) {
  const [owned] = await db.select({ id: s.categories.id }).from(s.categories).where(and(eq(s.categories.id, categoryId), eq(s.categories.userId, userId))).limit(1);
  if (!owned) return;
  await db.update(s.tasks).set({ categoryId: null }).where(and(eq(s.tasks.userId, userId), eq(s.tasks.categoryId, categoryId)));
  await db.delete(s.categories).where(and(eq(s.categories.id, categoryId), eq(s.categories.userId, userId)));
}

/** Deletes a label and removes it from every task. */
export async function deleteLabel(db: Tx, userId: string, labelId: string) {
  const [owned] = await db.select({ id: s.labels.id }).from(s.labels).where(and(eq(s.labels.id, labelId), eq(s.labels.userId, userId))).limit(1);
  if (!owned) return;
  await db.delete(s.taskLabels).where(eq(s.taskLabels.labelId, labelId));
  await db.delete(s.labels).where(and(eq(s.labels.id, labelId), eq(s.labels.userId, userId)));
}

/** Deletes a habit with its whole check-in history. */
export async function deleteHabit(db: Tx, userId: string, habitId: string) {
  const [owned] = await db.select({ id: s.habits.id }).from(s.habits).where(and(eq(s.habits.id, habitId), eq(s.habits.userId, userId))).limit(1);
  if (!owned) return;
  await db.delete(s.habitLogs).where(eq(s.habitLogs.habitId, habitId));
  await db.delete(s.habits).where(and(eq(s.habits.id, habitId), eq(s.habits.userId, userId)));
}

/** Deletes a goal with its milestones and project links (the projects themselves stay). */
export async function deleteGoal(db: Tx, userId: string, goalId: string) {
  const [owned] = await db.select({ id: s.goals.id }).from(s.goals).where(and(eq(s.goals.id, goalId), eq(s.goals.userId, userId))).limit(1);
  if (!owned) return;
  await db.delete(s.milestones).where(eq(s.milestones.goalId, goalId));
  await db.delete(s.goalProjects).where(eq(s.goalProjects.goalId, goalId));
  await db.delete(s.goals).where(and(eq(s.goals.id, goalId), eq(s.goals.userId, userId)));
}

/** Removes all of a user's data but keeps the account and its sessions (restore, demo reseed). */
export async function wipeUserData(db: Tx, userId: string) {
  const tasks = db.select({ id: s.tasks.id }).from(s.tasks).where(eq(s.tasks.userId, userId));
  const habits = db.select({ id: s.habits.id }).from(s.habits).where(eq(s.habits.userId, userId));
  const goals = db.select({ id: s.goals.id }).from(s.goals).where(eq(s.goals.userId, userId));
  // Rows that point at the user only through a parent go first.
  await db.delete(s.checklistItems).where(inArray(s.checklistItems.taskId, tasks));
  await db.delete(s.taskLabels).where(inArray(s.taskLabels.taskId, tasks));
  await db.delete(s.habitLogs).where(inArray(s.habitLogs.habitId, habits));
  await db.delete(s.milestones).where(inArray(s.milestones.goalId, goals));
  await db.delete(s.goalProjects).where(inArray(s.goalProjects.goalId, goals));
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

/** Deletes an account completely: all data, every session, then the user row. */
export async function deleteAccount(db: Tx, userId: string) {
  await wipeUserData(db, userId);
  await db.delete(s.sessions).where(eq(s.sessions.userId, userId));
  await db.delete(s.users).where(eq(s.users.id, userId));
}
