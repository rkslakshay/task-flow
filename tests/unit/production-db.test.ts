import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createDb, databaseTarget, isLocalDatabase, isTransientDbError, runMigrations, schema as s, shouldAutoMigrate, TransientDbError, withDbRetry, type Holder } from "@/db";
import { resolveDbTarget } from "@/db/target";
import type { Command } from "@/lib/commands";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
const { executeCommand } = await import("@/lib/server/commands");
const { deleteAccount, deleteTaskTree } = await import("@/lib/server/cascade");
const { countHit, underLimit } = await import("@/lib/server/rate-limit");
const { inviteCodeMatches, registrationMode } = await import("@/lib/server/registration");

const dir = mkdtempSync(path.join(tmpdir(), "taskflow-prod-"));
const fileUrl = (name: string) => `file:${path.join(dir, name).replace(/\\/g, "/")}`;
const opened: Holder[] = [];
afterAll(() => {
  for (const h of opened) h.client.close();
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Windows can keep a just-closed SQLite file locked for a moment; the OS temp folder is cleaned later.
  }
});

/** A database with the real schema, migrated normally: foreign keys enforced, as in local SQLite. */
async function withForeignKeys() {
  const h = await createDb(fileUrl(`fk-${randomUUID()}.db`));
  opened.push(h);
  await runMigrations(h);
  return h;
}

/**
 * The same schema with every FOREIGN KEY clause removed: nothing cascades, nothing is checked.
 * This is how a Turso connection behaves with its default `foreign_keys = OFF`.
 */
async function withoutForeignKeys() {
  const h = await createDb(fileUrl(`nofk-${randomUUID()}.db`));
  opened.push(h);
  const files = readdirSync("drizzle").filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    const stripped = readFileSync(path.join("drizzle", file), "utf8")
      .split("\n")
      .filter((line) => !line.includes("FOREIGN KEY"))
      .join("\n")
      .replace(/,(\s*\n\);)/g, "$1");
    for (const stmt of stripped.split("--> statement-breakpoint").map((x) => x.trim()).filter(Boolean)) await h.client.execute(stmt);
  }
  return h;
}

const at = "2026-11-07T10:00:00.000Z";
const run = (h: Holder, userId: string, ...cmds: Command[]) => h.db.transaction(async (tx) => {
  for (const c of cmds) await executeCommand(tx, userId, c);
});
const count = async (h: Holder, table: string, where = "1=1") => Number((await h.client.execute(`SELECT count(*) AS n FROM ${table} WHERE ${where}`)).rows[0].n);

/** Rows whose parent row no longer exists, across every relationship in the schema. */
async function orphans(h: Holder) {
  const checks: [string, string][] = [
    ["tasks", "user_id NOT IN (SELECT id FROM users) OR (parent_id IS NOT NULL AND parent_id NOT IN (SELECT id FROM tasks)) OR (project_id IS NOT NULL AND project_id NOT IN (SELECT id FROM projects)) OR (category_id IS NOT NULL AND category_id NOT IN (SELECT id FROM categories))"],
    ["checklist_items", "task_id NOT IN (SELECT id FROM tasks)"],
    ["task_labels", "task_id NOT IN (SELECT id FROM tasks) OR label_id NOT IN (SELECT id FROM labels)"],
    ["habit_logs", "habit_id NOT IN (SELECT id FROM habits)"],
    ["milestones", "goal_id NOT IN (SELECT id FROM goals)"],
    ["goal_projects", "goal_id NOT IN (SELECT id FROM goals) OR project_id NOT IN (SELECT id FROM projects)"],
    ["focus_sessions", "user_id NOT IN (SELECT id FROM users) OR (task_id IS NOT NULL AND task_id NOT IN (SELECT id FROM tasks))"],
    ...["projects", "labels", "categories", "habits", "goals", "notifications", "activity", "sessions"].map((t): [string, string] => [t, "user_id NOT IN (SELECT id FROM users)"]),
  ];
  const found: Record<string, number> = {};
  for (const [table, where] of checks) {
    const n = await count(h, table, where);
    if (n) found[table] = n;
  }
  return found;
}

async function addUser(h: Holder) {
  const id = randomUUID();
  await h.db.insert(s.users).values({ id, email: `${id}@example.test`, name: "U", passwordHash: "x", recoveryHash: "x", settings: {} });
  return id;
}

/** A user with one of everything, linked together the way the app links them. */
async function populate(h: Holder, userId: string) {
  const ids = { project: randomUUID(), category: randomUUID(), label: randomUUID(), task: randomUUID(), sub: randomUUID(), subsub: randomUUID(), habit: randomUUID(), goal: randomUUID(), focus: randomUUID() };
  const task = (id: string, parentId: string | null) =>
    ({ type: "task.create", data: { id, title: `t-${id.slice(0, 4)}`, createdAt: at, parentId, projectId: ids.project, categoryId: ids.category, labelIds: [ids.label], checklist: [{ id: randomUUID(), text: "step", done: false }] } }) as Command;
  await run(h, userId,
    { type: "project.create", data: { id: ids.project, name: "P", createdAt: at } } as Command,
    { type: "category.create", data: { id: ids.category, name: "C", color: "#000000" } } as Command,
    { type: "label.create", data: { id: ids.label, name: "L", color: "#000000" } } as Command,
    task(ids.task, null),
    task(ids.sub, ids.task),
    task(ids.subsub, ids.sub),
    { type: "focus.create", data: { id: ids.focus, taskId: ids.sub, kind: "pomodoro", plannedSeconds: 1500, actualSeconds: 1500, completed: true, startedAt: at, endedAt: at } } as Command,
    { type: "habit.create", data: { id: ids.habit, name: "H", createdAt: at } } as Command,
    { type: "habit.log", habitId: ids.habit, date: "2026-11-06", done: true } as Command,
    { type: "goal.create", data: { id: ids.goal, title: "G", createdAt: at, projectIds: [ids.project] } } as Command,
    { type: "milestone.create", data: { id: randomUUID(), goalId: ids.goal, title: "M" } } as Command,
  );
  return ids;
}

describe("database selection", () => {
  it("uses the native driver only for local files and HTTP for remote databases", async () => {
    const local = await createDb(fileUrl("select.db"));
    opened.push(local);
    expect(local.client.protocol).toBe("file");
    const remote = await createDb("libsql://example-db.turso.io", "not-a-real-token");
    expect(remote.client.protocol).toBe("http");
    remote.client.close();
  });

  it("migrates automatically only local databases", () => {
    expect(isLocalDatabase("file:./data/taskflow.db")).toBe(true);
    expect(shouldAutoMigrate("file:./data/taskflow.db")).toBe(true);
    expect(shouldAutoMigrate("libsql://example-db.turso.io")).toBe(false);
    expect(shouldAutoMigrate("https://example-db.turso.io")).toBe(false);
  });

  it("describes a target without ever including credentials", () => {
    expect(databaseTarget("libsql://example-db.turso.io?authToken=secret-value")).toBe("example-db.turso.io");
    expect(databaseTarget("file:./data/x.db")).toBe("./data/x.db");
  });
});

describe("maintenance script targets", () => {
  const remote = "libsql://prod-db.turso.io";
  const env = { DATABASE_AUTH_TOKEN: "t" };
  it("uses a local file with no flags, and refuses --remote for it", () => {
    expect(resolveDbTarget("file:./data/x.db", []).remote).toBe(false);
    expect(() => resolveDbTarget("file:./data/x.db", ["--remote"])).toThrow(/local file/);
  });
  it("refuses a remote database without --remote and an exact host confirmation", () => {
    expect(() => resolveDbTarget(remote, [], env)).toThrow(/--remote --confirm-host=prod-db.turso.io/);
    expect(() => resolveDbTarget(remote, ["--remote"], env)).toThrow(/confirm-host/);
    expect(() => resolveDbTarget(remote, ["--remote", "--confirm-host=other.turso.io"], env)).toThrow(/match/);
    expect(() => resolveDbTarget(remote, ["--remote", "--confirm-host=prod-db.turso.io"], {})).toThrow(/DATABASE_AUTH_TOKEN/);
    expect(resolveDbTarget(remote, ["--remote", "--confirm-host=prod-db.turso.io"], env)).toMatchObject({ remote: true, label: "prod-db.turso.io" });
  });
});

for (const [name, open] of [["foreign keys enforced (local SQLite)", withForeignKeys], ["foreign keys not enforced (Turso default)", withoutForeignKeys]] as const) {
  describe(`deletes with ${name}`, () => {
    it("the simulation matches the setting", async () => {
      const h = await open();
      const fks = Number((await h.client.execute("SELECT count(*) AS n FROM pragma_foreign_key_list('tasks')")).rows[0].n);
      expect(fks > 0).toBe(open === withForeignKeys);
    });

    it("removes or detaches every dependent row, and only the owner's", async () => {
      const h = await open();
      const a = await addUser(h);
      const b = await addUser(h);
      const ids = await populate(h, a);
      await populate(h, b);
      const bTasksBefore = await count(h, "tasks", `user_id = '${b}'`);

      // Another user cannot delete A's things, even with the right ids.
      await run(h, b, { type: "task.delete", id: ids.task } as Command, { type: "project.delete", id: ids.project } as Command, { type: "habit.delete", id: ids.habit } as Command, { type: "goal.delete", id: ids.goal } as Command, { type: "label.delete", id: ids.label } as Command);
      expect(await count(h, "tasks", `user_id = '${a}'`)).toBe(3);
      expect(await count(h, "task_labels", `label_id = '${ids.label}'`)).toBe(3);

      await run(h, a, { type: "label.delete", id: ids.label } as Command);
      expect(await count(h, "task_labels", `label_id = '${ids.label}'`)).toBe(0);
      await run(h, a, { type: "category.delete", id: ids.category } as Command);
      expect(await count(h, "tasks", `category_id = '${ids.category}'`)).toBe(0);
      await run(h, a, { type: "project.delete", id: ids.project } as Command);
      expect(await count(h, "tasks", `project_id = '${ids.project}'`)).toBe(0);
      expect(await count(h, "tasks", `user_id = '${a}'`)).toBe(3); // tasks stay, detached
      expect(await count(h, "goal_projects", `project_id = '${ids.project}'`)).toBe(0);

      await run(h, a, { type: "task.delete", id: ids.task } as Command);
      expect(await count(h, "tasks", `user_id = '${a}'`)).toBe(0); // with its subtasks, at any depth
      const [focus] = await h.db.select().from(s.focusSessions).where(eq(s.focusSessions.id, ids.focus));
      expect(focus.taskId).toBeNull(); // focus time is kept, the link is cleared

      await run(h, a, { type: "habit.delete", id: ids.habit } as Command, { type: "goal.delete", id: ids.goal } as Command);
      expect(await count(h, "habit_logs", `habit_id = '${ids.habit}'`)).toBe(0);
      expect(await count(h, "milestones", `goal_id = '${ids.goal}'`)).toBe(0);

      expect(await orphans(h)).toEqual({});
      expect(await count(h, "tasks", `user_id = '${b}'`)).toBe(bTasksBefore);
    });

    it("deleting an account leaves nothing behind and does not touch other accounts", async () => {
      const h = await open();
      const a = await addUser(h);
      const b = await addUser(h);
      await populate(h, a);
      await populate(h, b);
      await h.db.insert(s.sessions).values({ id: randomUUID(), userId: a, expiresAt: "2099-01-01T00:00:00.000Z" });
      const bRows = await count(h, "tasks", `user_id = '${b}'`);
      await h.db.transaction((tx) => deleteAccount(tx, a));
      for (const table of ["tasks", "projects", "labels", "categories", "habits", "goals", "focus_sessions", "activity", "sessions"]) {
        expect(await count(h, table, `user_id = '${a}'`), table).toBe(0);
      }
      expect(await count(h, "users", `id = '${a}'`)).toBe(0);
      expect(await orphans(h)).toEqual({});
      expect(await count(h, "tasks", `user_id = '${b}'`)).toBe(bRows);
    });

    it("a failed transaction leaves nothing half-deleted", async () => {
      const h = await open();
      const a = await addUser(h);
      const ids = await populate(h, a);
      await expect(h.db.transaction(async (tx) => {
        await deleteTaskTree(tx, a, ids.task);
        throw new Error("boom");
      })).rejects.toThrow("boom");
      expect(await count(h, "tasks", `user_id = '${a}'`)).toBe(3);
      expect(await count(h, "checklist_items")).toBe(3);
    });
  });
}

describe("retrying transient write conflicts", () => {
  const busy = () => Object.assign(new Error("SQLITE_BUSY: database is locked"), { code: "SQLITE_BUSY" });

  it("recognises busy and locked errors only", () => {
    expect(isTransientDbError(busy())).toBe(true);
    expect(isTransientDbError(new Error("wrapped", { cause: busy() }))).toBe(true);
    expect(isTransientDbError(Object.assign(new Error("x"), { code: "SQLITE_LOCKED_SHAREDCACHE" }))).toBe(true);
    expect(isTransientDbError(Object.assign(new Error("all connections held"), { code: "TRANSACTION_ACTIVE" }))).toBe(true);
    expect(isTransientDbError(new Error("UNIQUE constraint failed: users.email"))).toBe(false);
    expect(isTransientDbError(new Error("Referenced item not found"))).toBe(false);
  });

  it("retries until it succeeds", async () => {
    let calls = 0;
    const result = await withDbRetry(async () => {
      calls++;
      if (calls < 3) throw busy();
      return "saved";
    }, { baseMs: 1 });
    expect(result).toBe("saved");
    expect(calls).toBe(3);
  });

  it("gives up after a bounded number of attempts with a recognisable error", async () => {
    let calls = 0;
    await expect(withDbRetry(async () => {
      calls++;
      throw busy();
    }, { attempts: 4, baseMs: 1 })).rejects.toBeInstanceOf(TransientDbError);
    expect(calls).toBe(4);
  });

  it("never retries a permanent error", async () => {
    let calls = 0;
    await expect(withDbRetry(async () => {
      calls++;
      throw new Error("Referenced item not found");
    }, { baseMs: 1 })).rejects.toThrow("Referenced item not found");
    expect(calls).toBe(1);
  });

  it("concurrent writes all land exactly once with retries", async () => {
    const h = await withForeignKeys();
    const u = await addUser(h);
    const results = await Promise.allSettled(
      Array.from({ length: 25 }, (_, i) =>
        withDbRetry(() => h.db.transaction(async (tx) => {
          await executeCommand(tx, u, { type: "label.create", data: { id: `label-${i}`, name: `L${i}`, color: "#000000" } } as Command);
          await tx.update(s.users).set({ dataVersion: sql`${s.users.dataVersion} + 1` }).where(eq(s.users.id, u));
        }), { attempts: 12, baseMs: 10, maxMs: 400 }),
      ),
    );
    expect(results.filter((r) => r.status === "rejected")).toEqual([]);
    expect(await count(h, "labels", `user_id = '${u}'`)).toBe(25);
    const [user] = await h.db.select({ v: s.users.dataVersion }).from(s.users).where(eq(s.users.id, u));
    expect(user.v).toBe(25);
  });
});

describe("rate limiting counters", () => {
  it("counts concurrent hits exactly, and resets after the window", async () => {
    const h = await withForeignKeys();
    const limit = { key: `test:${randomUUID()}`, max: 20, windowMs: 60_000 };
    await Promise.all(Array.from({ length: 15 }, () => withDbRetry(() => countHit(h.db, limit), { attempts: 12, baseMs: 10 })));
    const [row] = await h.db.select().from(s.loginAttempts).where(eq(s.loginAttempts.key, limit.key));
    expect(row.count).toBe(15);
    expect(await underLimit(h.db, limit)).toBe(true);
    for (let i = 0; i < 5; i++) await countHit(h.db, limit);
    expect(await underLimit(h.db, limit)).toBe(false);
    await h.db.update(s.loginAttempts).set({ windowStart: "2000-01-01T00:00:00.000Z" }).where(eq(s.loginAttempts.key, limit.key));
    expect(await underLimit(h.db, limit)).toBe(true);
    await countHit(h.db, limit);
    const [fresh] = await h.db.select().from(s.loginAttempts).where(eq(s.loginAttempts.key, limit.key));
    expect(fresh.count).toBe(1);
  });
});

describe("registration policy", () => {
  it("is open locally, closed by default on a remote database, and follows explicit settings", () => {
    expect(registrationMode({ DATABASE_URL: "file:./data/taskflow.db" })).toBe("open");
    expect(registrationMode({ DATABASE_URL: "libsql://prod.turso.io" })).toBe("closed");
    expect(registrationMode({ DATABASE_URL: "libsql://prod.turso.io", TASKFLOW_REGISTRATION_INVITE_CODE: "friends" })).toBe("invite");
    expect(registrationMode({ DATABASE_URL: "file:./x.db", TASKFLOW_REGISTRATION_INVITE_CODE: "friends" })).toBe("invite");
    expect(registrationMode({ DATABASE_URL: "libsql://prod.turso.io", TASKFLOW_REGISTRATION_INVITE_CODE: "friends", TASKFLOW_REGISTRATION: "closed" })).toBe("closed");
    expect(registrationMode({ DATABASE_URL: "libsql://prod.turso.io", TASKFLOW_REGISTRATION_INVITE_CODE: "   " })).toBe("closed");
  });

  it("compares invite codes exactly", () => {
    const env = { TASKFLOW_REGISTRATION_INVITE_CODE: "friends-2026" };
    expect(inviteCodeMatches("friends-2026", env)).toBe(true);
    expect(inviteCodeMatches(" friends-2026 ", env)).toBe(true);
    expect(inviteCodeMatches("friends-2025", env)).toBe(false);
    expect(inviteCodeMatches("", env)).toBe(false);
    expect(inviteCodeMatches(undefined, env)).toBe(false);
    expect(inviteCodeMatches("anything", {})).toBe(false);
  });
});
