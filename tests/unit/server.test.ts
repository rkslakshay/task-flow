import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDb, runMigrations, schema as s, type DB } from "@/db";
import { backupToCommands, isBackup, BACKUP_FORMAT, type Backup } from "@/lib/backup";
import type { Command } from "@/lib/commands";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
const { bumpVersion, executeCommand, getSnapshot, wipeUserData } = await import("@/lib/server/commands");
const { checkThrottle, clearThrottle, hashSecret, hashToken, newRecoveryKey, recordFailure, verifySecret, createSession } = await import("@/lib/server/auth");

const at = "2026-11-07T10:00:00.000Z";
const dir = mkdtempSync(path.join(tmpdir(), "taskflow-test-"));
const holder = await createDb(`file:${path.join(dir, "test.db").replace(/\\/g, "/")}`);
const db: DB = holder.db;

const ALICE = "user-alice";
const BOB = "user-bob--";
const userRow = async (id: string) => (await db.select().from(s.users).where(eq(s.users.id, id)))[0];
const run = (user: string, c: Command) => db.transaction((tx) => executeCommand(tx, user, c));
const snapshot = async (id: string) => getSnapshot(db, await userRow(id));
let seq = 0;
const newKey = (p = "item") => `${p}-${String(++seq).padStart(6, "0")}`;
const createTask = async (user: string, extra: Record<string, unknown> = {}) => {
  const id = newKey("task");
  await run(user, { type: "task.create", data: { id, title: "Task", createdAt: at, ...extra } } as Command);
  return id;
};

beforeAll(async () => {
  await runMigrations(holder);
  for (const [id, email] of [[ALICE, "alice@test.test"], [BOB, "bob@test.test"]]) {
    await db.insert(s.users).values({ id, email, name: id, passwordHash: "x", recoveryHash: "x" });
  }
});
beforeEach(async () => {
  await wipeUserData(db, ALICE);
  await wipeUserData(db, BOB);
});
afterAll(() => {
  holder.client.close();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* Windows may hold the file a moment longer; it is in the temp folder */
  }
});

describe("passwords and tokens", () => {
  it("hashes with a random salt and verifies", async () => {
    const a = await hashSecret("correct horse");
    const b = await hashSecret("correct horse");
    expect(a).not.toBe(b);
    expect(a).not.toContain("correct");
    expect(a.startsWith("scrypt$")).toBe(true);
    expect(await verifySecret("correct horse", a)).toBe(true);
    expect(await verifySecret("wrong horse", a)).toBe(false);
    expect(await verifySecret("anything", "not-a-hash")).toBe(false);
  });
  it("stores only a hash of the session token", async () => {
    const { token } = await createSession(db, ALICE, "test");
    const rows = await db.select().from(s.sessions).where(eq(s.sessions.userId, ALICE));
    expect(rows.some((r) => r.id === token)).toBe(false);
    expect(rows.some((r) => r.id === hashToken(token))).toBe(true);
  });
  it("makes recovery keys in the documented format", () => {
    expect(newRecoveryKey()).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/);
    expect(newRecoveryKey()).not.toBe(newRecoveryKey());
  });
  it("throttles repeated failures, then clears", async () => {
    const key = "login:throttle@test.test";
    expect(await checkThrottle(db, key)).toBe(true);
    for (let i = 0; i < 10; i++) await recordFailure(db, key);
    expect(await checkThrottle(db, key)).toBe(false);
    await clearThrottle(db, key);
    expect(await checkThrottle(db, key)).toBe(true);
  });
});

describe("relational integrity", () => {
  it("has foreign keys switched on", async () => {
    await expect(db.insert(s.habitLogs).values({ habitId: "does-not-exist", date: "2026-11-07" })).rejects.toThrow();
  });
  it("cascades subtasks, checklist and labels when a task is deleted", async () => {
    const label = newKey("label");
    await run(ALICE, { type: "label.create", data: { id: label, name: "L", color: "#000000" } });
    const parent = await createTask(ALICE, { labelIds: [label], checklist: [{ id: "check-001", text: "x", done: false }] });
    await createTask(ALICE, { parentId: parent });
    await run(ALICE, { type: "task.delete", id: parent });
    expect((await snapshot(ALICE)).tasks).toEqual([]);
    expect(await db.select().from(s.checklistItems)).toEqual([]);
    expect(await db.select().from(s.taskLabels)).toEqual([]);
  });
  it("keeps tasks when their project is deleted", async () => {
    const project = newKey("proj");
    await run(ALICE, { type: "project.create", data: { id: project, name: "P", createdAt: at } });
    await createTask(ALICE, { projectId: project });
    await run(ALICE, { type: "project.delete", id: project });
    const d = await snapshot(ALICE);
    expect(d.projects).toEqual([]);
    expect(d.tasks[0].projectId).toBeNull();
  });
});

describe("persistence through snapshots", () => {
  it("round-trips a full task including labels, checklist and recurrence", async () => {
    const label = newKey("label");
    await run(ALICE, { type: "label.create", data: { id: label, name: "L", color: "#112233" } });
    const id = await createTask(ALICE, {
      description: "d",
      priority: 3,
      dueAt: "2026-11-08T18:00:00.000Z",
      timed: true,
      estimateMinutes: 45,
      recurrence: { freq: "weekly", interval: 1, weekdays: [1] },
      labelIds: [label],
      checklist: [{ id: "check-001", text: "one", done: false }, { id: "check-002", text: "two", done: true }],
    });
    const t = (await snapshot(ALICE)).tasks.find((x) => x.id === id)!;
    expect(t).toMatchObject({ priority: 3, timed: true, estimateMinutes: 45, labelIds: [label], recurrence: { freq: "weekly", interval: 1, weekdays: [1] } });
    expect(t.checklist.map((c) => [c.text, c.done])).toEqual([["one", false], ["two", true]]);
  });
  it("applies updates and records activity once", async () => {
    const id = await createTask(ALICE, { title: "Ship" });
    await run(ALICE, { type: "task.update", id, patch: { status: "done", completedAt: at }, at });
    await run(ALICE, { type: "task.update", id, patch: { status: "done", completedAt: at }, at });
    const d = await snapshot(ALICE);
    expect(d.tasks[0]).toMatchObject({ status: "done", completedAt: at });
    expect(d.activity.filter((a) => a.verb === "completed")).toHaveLength(1);
  });
  it("is idempotent when an offline queue replays", async () => {
    const id = newKey("task");
    const create: Command = { type: "task.create", data: { id, title: "Once", createdAt: at } };
    await run(ALICE, create);
    await run(ALICE, create);
    const habit = newKey("habit");
    await run(ALICE, { type: "habit.create", data: { id: habit, name: "H", createdAt: at } });
    const log: Command = { type: "habit.log", habitId: habit, date: "2026-11-07", done: true };
    await run(ALICE, log);
    await run(ALICE, log);
    const d = await snapshot(ALICE);
    expect(d.tasks).toHaveLength(1);
    expect(d.habitLogs).toHaveLength(1);
  });
  it("tolerates an update to a task deleted elsewhere", async () => {
    await expect(run(ALICE, { type: "task.update", id: "gone-gone-gone", patch: { title: "x" }, at })).resolves.toBeUndefined();
  });
  it("stores goals with milestones and linked projects", async () => {
    const project = newKey("proj");
    await run(ALICE, { type: "project.create", data: { id: project, name: "P", createdAt: at } });
    const goal = newKey("goal");
    await run(ALICE, { type: "goal.create", data: { id: goal, title: "G", projectIds: [project], createdAt: at } });
    await run(ALICE, { type: "milestone.create", data: { id: newKey("mile"), goalId: goal, title: "M" } });
    const g = (await snapshot(ALICE)).goals[0];
    expect(g.projectIds).toEqual([project]);
    expect(g.milestones[0].title).toBe("M");
    await run(ALICE, { type: "project.delete", id: project });
    expect((await snapshot(ALICE)).goals[0].projectIds).toEqual([]);
  });
  it("de-duplicates notifications and merges settings", async () => {
    const data = { type: "system" as const, title: "t", body: "", href: null, dedupeKey: "same", createdAt: at };
    await run(ALICE, { type: "notification.create", data: { ...data, id: newKey("note") } });
    await run(ALICE, { type: "notification.create", data: { ...data, id: newKey("note") } });
    expect((await snapshot(ALICE)).notifications).toHaveLength(1);
    await run(ALICE, { type: "settings.update", settings: { theme: "light" } });
    await run(ALICE, { type: "settings.update", settings: { weekStart: 0 } });
    expect((await snapshot(ALICE)).user.settings).toMatchObject({ theme: "light", weekStart: 0, pomodoroWork: 25 });
  });
  it("never exposes secrets in a snapshot", async () => {
    const json = JSON.stringify(await snapshot(ALICE));
    expect(json).not.toContain("passwordHash");
    expect(json).not.toContain("recoveryHash");
  });
});

describe("user data isolation", () => {
  it("does not show one user's data to another", async () => {
    await createTask(ALICE, { title: "Alice private" });
    expect((await snapshot(BOB)).tasks).toEqual([]);
  });
  it("blocks every cross-user write", async () => {
    const task = await createTask(ALICE, { title: "Alice private" });
    const project = newKey("proj");
    await run(ALICE, { type: "project.create", data: { id: project, name: "Secret", createdAt: at } });
    const habit = newKey("habit");
    await run(ALICE, { type: "habit.create", data: { id: habit, name: "H", createdAt: at } });
    const goal = newKey("goal");
    await run(ALICE, { type: "goal.create", data: { id: goal, title: "G", createdAt: at } });
    const milestone = newKey("mile");
    await run(ALICE, { type: "milestone.create", data: { id: milestone, goalId: goal, title: "M" } });

    await run(BOB, { type: "task.update", id: task, patch: { title: "hacked" }, at });
    await run(BOB, { type: "task.delete", id: task });
    await run(BOB, { type: "project.update", id: project, patch: { name: "hacked" } });
    await run(BOB, { type: "project.delete", id: project });
    await run(BOB, { type: "habit.log", habitId: habit, date: "2026-11-07", done: true });
    await run(BOB, { type: "habit.delete", id: habit });
    await run(BOB, { type: "goal.delete", id: goal });
    await run(BOB, { type: "milestone.update", id: milestone, patch: { title: "hacked" } });
    await run(BOB, { type: "milestone.delete", id: milestone });

    const d = await snapshot(ALICE);
    expect(d.tasks[0].title).toBe("Alice private");
    expect(d.projects[0].name).toBe("Secret");
    expect(d.habits).toHaveLength(1);
    expect(d.habitLogs).toEqual([]);
    expect(d.goals[0].milestones[0].title).toBe("M");
  });
  it("refuses references to another user's records", async () => {
    const project = newKey("proj");
    await run(ALICE, { type: "project.create", data: { id: project, name: "Secret", createdAt: at } });
    const parent = await createTask(ALICE);
    const goal = newKey("goal");
    await run(ALICE, { type: "goal.create", data: { id: goal, title: "G", createdAt: at } });
    await expect(run(BOB, { type: "task.create", data: { id: newKey("task"), title: "x", projectId: project, createdAt: at } })).rejects.toThrow("not found");
    await expect(run(BOB, { type: "task.create", data: { id: newKey("task"), title: "x", parentId: parent, createdAt: at } })).rejects.toThrow("not found");
    await expect(run(BOB, { type: "goal.create", data: { id: newKey("goal"), title: "x", projectIds: [project], createdAt: at } })).rejects.toThrow("not found");
    await expect(run(BOB, { type: "milestone.create", data: { id: newKey("mile"), goalId: goal, title: "x" } })).rejects.toThrow("not found");
    const own = await createTask(BOB);
    await expect(run(BOB, { type: "task.update", id: own, patch: { projectId: project }, at })).rejects.toThrow("not found");
    await expect(run(BOB, { type: "task.update", id: own, patch: { parentId: own }, at })).rejects.toThrow("own parent");
  });
  it("cannot hijack another user's id by creating with it", async () => {
    const id = await createTask(ALICE, { title: "Alice" });
    await run(BOB, { type: "task.create", data: { id, title: "Bob", createdAt: at } });
    expect((await snapshot(ALICE)).tasks[0].title).toBe("Alice");
    expect((await snapshot(BOB)).tasks).toEqual([]);
  });
});

describe("backup and restore", () => {
  const backupOf = async (id: string): Promise<Backup> => {
    const d = await snapshot(id);
    return { format: BACKUP_FORMAT, version: 1, exportedAt: at, userId: id, data: { ...d, settings: d.user.settings } };
  };
  const seed = async () => {
    const label = newKey("label");
    await run(ALICE, { type: "label.create", data: { id: label, name: "L", color: "#112233" } });
    const project = newKey("proj");
    await run(ALICE, { type: "project.create", data: { id: project, name: "P", createdAt: at } });
    const parent = await createTask(ALICE, { title: "Parent", projectId: project, labelIds: [label] });
    await createTask(ALICE, { title: "Child", parentId: parent });
    const habit = newKey("habit");
    await run(ALICE, { type: "habit.create", data: { id: habit, name: "H", createdAt: at } });
    await run(ALICE, { type: "habit.log", habitId: habit, date: "2026-11-07", done: true });
    await run(ALICE, { type: "focus.create", data: { id: newKey("focu"), taskId: parent, kind: "pomodoro", plannedSeconds: 60, actualSeconds: 60, completed: true, startedAt: at, endedAt: at } });
    const goal = newKey("goal");
    await run(ALICE, { type: "goal.create", data: { id: goal, title: "G", projectIds: [project], createdAt: at } });
    await run(ALICE, { type: "milestone.create", data: { id: newKey("mile"), goalId: goal, title: "M" } });
  };
  const counts = (d: Awaited<ReturnType<typeof snapshot>>) => ({ t: d.tasks.length, p: d.projects.length, l: d.labels.length, h: d.habits.length, hl: d.habitLogs.length, f: d.focusSessions.length, g: d.goals.length, m: d.goals[0]?.milestones.length });
  const restore = async (user: string, b: Backup, remapIds: boolean) => {
    const cmds = backupToCommands(b, { remapIds, newId: () => newKey("remap") });
    await db.transaction(async (tx) => {
      for (const c of cmds) await executeCommand(tx, user, c, { silent: true });
    });
  };

  it("restores a wiped account exactly", async () => {
    await seed();
    const b = await backupOf(ALICE);
    const before = counts(await snapshot(ALICE));
    await wipeUserData(db, ALICE);
    expect((await snapshot(ALICE)).tasks).toEqual([]);
    await restore(ALICE, b, false);
    expect(counts(await snapshot(ALICE))).toEqual(before);
  });
  it("merges idempotently into the same account", async () => {
    await seed();
    const b = await backupOf(ALICE);
    const before = counts(await snapshot(ALICE));
    await restore(ALICE, b, false);
    expect(counts(await snapshot(ALICE))).toEqual(before);
  });
  it("imports into another account with new ids, leaving the original alone", async () => {
    await seed();
    const b = await backupOf(ALICE);
    const before = counts(await snapshot(ALICE));
    await restore(BOB, b, true);
    expect(counts(await snapshot(BOB))).toEqual(before);
    const bob = await snapshot(BOB);
    const alice = await snapshot(ALICE);
    expect(bob.tasks.find((t) => t.title === "Child")!.parentId).toBe(bob.tasks.find((t) => t.title === "Parent")!.id);
    expect(bob.tasks.map((t) => t.id).some((id) => alice.tasks.some((x) => x.id === id))).toBe(false);
  });
  it("orders parents first even if the file does not", async () => {
    await seed();
    const b = await backupOf(ALICE);
    b.data.tasks = [...b.data.tasks].sort((x) => (x.parentId ? -1 : 1));
    await wipeUserData(db, ALICE);
    await expect(restore(ALICE, b, false)).resolves.toBeUndefined();
  });
  it("rejects files that are not backups or have invalid contents", () => {
    expect(isBackup({ hello: "world" })).toBe(false);
    expect(isBackup({ format: BACKUP_FORMAT, version: 99, data: { tasks: [] } })).toBe(false);
    const bad = { format: BACKUP_FORMAT, version: 1, exportedAt: at, userId: "u", data: { tasks: [{ id: "x", title: "", createdAt: "nope", labelIds: [], checklist: [] }] } } as unknown as Backup;
    expect(() => backupToCommands(bad, { remapIds: false, newId: () => "x" })).toThrow();
  });
});

describe("sync versioning", () => {
  it("reports a version that rises once per applied change", async () => {
    const v0 = (await snapshot(ALICE)).version;
    await db.transaction(async (tx) => {
      await executeCommand(tx, ALICE, { type: "label.create", data: { id: newKey("label"), name: "v", color: "#000000" } });
      await bumpVersion(tx, ALICE);
    });
    await db.transaction((tx) => bumpVersion(tx, ALICE));
    expect((await snapshot(ALICE)).version).toBe(v0 + 2);
    // Another account's counter is untouched.
    const bobBefore = (await snapshot(BOB)).version;
    await db.transaction((tx) => bumpVersion(tx, ALICE));
    expect((await snapshot(BOB)).version).toBe(bobBefore);
  });

  it("stores checklist items under the ids the client chose", async () => {
    const id = await createTask(ALICE, { checklist: [{ id: "check-aaa", text: "one", done: false }, { id: "check-bbb", text: "two", done: true }] });
    expect((await snapshot(ALICE)).tasks.find((t) => t.id === id)!.checklist.map((c) => c.id)).toEqual(["check-aaa", "check-bbb"]);
  });

  it("never drops a checklist item whose id is already taken", async () => {
    await createTask(ALICE, { checklist: [{ id: "check-shared", text: "first", done: false }] });
    const second = await createTask(ALICE, { checklist: [{ id: "check-shared", text: "second", done: false }, { id: "check-shared", text: "dupe", done: false }] });
    const items = (await snapshot(ALICE)).tasks.find((t) => t.id === second)!.checklist;
    expect(items.map((c) => c.text)).toEqual(["second", "dupe"]);
    expect(new Set(items.map((c) => c.id)).size).toBe(2);
  });
});
