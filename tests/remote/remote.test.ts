import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { TEST_DOMAIN, isTestEmail, loadDisposableTarget } from "./guard";

/**
 * Integration tests against the disposable Turso database named in .env.remote-test.
 * Every account created here uses @remote-test.taskflow.test and is deleted at the end; the
 * seeded demo accounts stay (they are test data too). Results are printed as a report.
 */
const target = loadDisposableTarget(); // throws, and nothing runs, unless the target is disposable
process.env.DATABASE_URL = target.url;
process.env.DATABASE_AUTH_TOKEN = target.token;
process.env.VERCEL = "1"; // exercise the hosted request-size limit in the backup route

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

const { createDb, schema: s, withDbRetry, isTransientDbError } = await import("@/db");
const { executeCommand, bumpVersion } = await import("@/lib/server/commands");
const { deleteAccount } = await import("@/lib/server/cascade");
const { countHit, underLimit } = await import("@/lib/server/rate-limit");
const auth = await import("@/app/api/auth/[action]/route");
const commands = await import("@/app/api/commands/route");
const data = await import("@/app/api/data/route");
const backup = await import("@/app/api/backup/route");
const { eq, like, sql } = await import("drizzle-orm");
type Command = import("@/lib/commands").Command;

const report: string[] = [];
const note = (line: string) => {
  report.push(line);
  console.log(`[remote] ${line}`);
};
async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const t0 = performance.now();
  const v = await fn();
  return [v, Math.round(performance.now() - t0)];
}
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const headers = (ip: string) => ({ "content-type": "application/json", host: "localhost", origin: "http://localhost", "x-forwarded-for": ip });
const authReq = (action: string, body: unknown, ip = "203.0.113.10") =>
  auth.POST(new Request(`http://localhost/api/auth/${action}`, { method: "POST", headers: headers(ip), body: JSON.stringify(body) }), { params: Promise.resolve({ action }) });
const send = (cmds: unknown[]) => commands.POST(new Request("http://localhost/api/commands", { method: "POST", headers: headers("203.0.113.10"), body: JSON.stringify({ commands: cmds }) }));
const loadData = () => data.GET(new Request("http://localhost/api/data", { headers: headers("203.0.113.10") }));
const testEmail = () => `${randomUUID().slice(0, 12)}@${TEST_DOMAIN}`;
const ip = () => `198.51.100.${Math.floor(Math.random() * 250) + 1}`;
const PASSWORD = "remote-test-password";
const at = () => new Date().toISOString();

type Holder = Awaited<ReturnType<typeof createDb>>;
let h: Holder; // a separate client, like a second serverless instance
const count = async (table: string, where = "1=1") => Number((await h.client.execute(`SELECT count(*) AS n FROM ${table} WHERE ${where}`)).rows[0].n);

async function newUser(): Promise<string> {
  const id = randomUUID();
  await h.db.insert(s.users).values({ id, email: testEmail(), name: "Remote Test", passwordHash: "x", recoveryHash: "x", settings: {} });
  return id;
}

beforeAll(async () => {
  h = await createDb(target.url, target.token);
  const tables = (await h.client.execute("SELECT count(*) AS n FROM sqlite_master WHERE name = '__drizzle_migrations'")).rows[0].n;
  if (Number(tables) !== 1) throw new Error("The disposable database is not migrated. Run npm run db:migrate -- --remote --confirm-host=<host> first.");
  const users = (await h.client.execute("SELECT email FROM users")).rows.map((r) => String(r.email));
  const foreign = users.filter((e) => !isTestEmail(e));
  if (foreign.length) throw new Error(`Refusing: the database holds ${foreign.length} account(s) not created by tests.`);
});

afterAll(async () => {
  // Remove every account these tests created (the demo accounts from the seed stay).
  if (h) {
    const mine = await h.db.select({ id: s.users.id }).from(s.users).where(like(s.users.email, `%@${TEST_DOMAIN}`));
    for (const u of mine) await withDbRetry(() => h.db.transaction((tx) => deleteAccount(tx, u.id)));
    await h.client.execute("DELETE FROM login_attempts WHERE key LIKE 'ip:%' OR key LIKE '%@remote-test.taskflow.test'");
    note(`cleanup: removed ${mine.length} test account(s)`);
    h.client.close();
  }
  console.log(`\n===== REMOTE REPORT =====\n${report.join("\n")}\n=========================`);
});

describe("driver", () => {
  it("connects through the HTTP client, runs Drizzle queries and prepared statements", async () => {
    expect(h.client.protocol).toBe("http");
    const [, first] = await timed(() => h.client.execute("SELECT 1"));
    const samples: number[] = [];
    for (let i = 0; i < 5; i++) samples.push((await timed(() => h.client.execute({ sql: "SELECT ? AS v", args: [i] })))[1]);
    const prepared = h.db.select({ n: sql<number>`count(*)` }).from(s.users).where(eq(s.users.email, sql.placeholder("e"))).prepare();
    const [rows] = await timed(() => prepared.execute({ e: "nobody@example.test" }));
    expect(rows[0].n).toBe(0);
    note(`driver: http client; first query ${first} ms; single query median ${median(samples)} ms`);
  });

  it("never loads the native SQLite module for a remote URL", () => {
    const res = spawnSync(process.execPath, ["--import", "tsx", path.join("tests", "remote", "native-probe.mts")], { encoding: "utf8", env: { ...process.env } });
    expect(res.stdout, res.stderr).toContain("native modules loaded: 0");
    note("driver: remote path loaded 0 native modules (local file path loads the native libsql addon)");
  });
});

describe("foreign keys on Turso", () => {
  it("reports and enforces foreign keys on plain queries and inside transactions", async () => {
    const pragma = (await h.client.execute("PRAGMA foreign_keys")).rows[0].foreign_keys;
    const orphan = await h.client.execute({ sql: "INSERT INTO projects (id, user_id, name, color, icon, created_at) VALUES (?, 'no-such-user', 'x', '#000000', 'folder', ?)", args: [randomUUID(), at()] }).then(() => "accepted", (e) => `rejected (${String(e.message).slice(0, 40)})`);
    const tx = await h.client.transaction("write");
    const inTx = await tx.execute({ sql: "INSERT INTO projects (id, user_id, name, color, icon, created_at) VALUES (?, 'no-such-user', 'x', '#000000', 'folder', ?)", args: [randomUUID(), at()] }).then(() => "accepted", (e) => `rejected (${String(e.message).slice(0, 40)})`);
    await tx.rollback();
    // Database-level cascade, without the app's explicit deletes.
    const u = await newUser();
    const p = randomUUID();
    await h.client.execute({ sql: "INSERT INTO projects (id, user_id, name, color, icon, created_at) VALUES (?, ?, 'p', '#000000', 'folder', ?)", args: [p, u, at()] });
    await h.client.execute({ sql: "DELETE FROM users WHERE id = ?", args: [u] });
    const cascaded = (await count("projects", `id = '${p}'`)) === 0;
    note(`foreign keys: PRAGMA foreign_keys=${pragma}; orphan insert ${orphan}; in transaction ${inTx}; database cascade on user delete: ${cascaded ? "yes" : "no"}`);
    // Whatever the provider does, the app must not depend on it: recorded, not asserted.
    await h.client.execute(`DELETE FROM projects WHERE user_id = 'no-such-user'`);
  });

  it("explicit deletes leave no orphans", async () => {
    const u = await newUser();
    const ids = { project: randomUUID(), category: randomUUID(), label: randomUUID(), task: randomUUID(), sub: randomUUID(), subsub: randomUUID(), habit: randomUUID(), goal: randomUUID(), focus: randomUUID() };
    const task = (id: string, parentId: string | null) => ({ type: "task.create", data: { id, title: "t", createdAt: at(), parentId, projectId: ids.project, categoryId: ids.category, labelIds: [ids.label], checklist: [{ id: randomUUID(), text: "c", done: false }] } }) as Command;
    const setup: Command[] = [
      { type: "project.create", data: { id: ids.project, name: "P", createdAt: at() } } as Command,
      { type: "category.create", data: { id: ids.category, name: "C", color: "#000000" } } as Command,
      { type: "label.create", data: { id: ids.label, name: "L", color: "#000000" } } as Command,
      task(ids.task, null),
      task(ids.sub, ids.task),
      task(ids.subsub, ids.sub),
      { type: "focus.create", data: { id: ids.focus, taskId: ids.sub, kind: "pomodoro", plannedSeconds: 60, actualSeconds: 60, completed: true, startedAt: at(), endedAt: at() } } as Command,
      { type: "habit.create", data: { id: ids.habit, name: "H", createdAt: at() } } as Command,
      { type: "habit.log", habitId: ids.habit, date: "2026-12-01", done: true } as Command,
      { type: "goal.create", data: { id: ids.goal, title: "G", createdAt: at(), projectIds: [ids.project] } } as Command,
      { type: "milestone.create", data: { id: randomUUID(), goalId: ids.goal, title: "M" } } as Command,
    ];
    const [, setupMs] = await timed(() => withDbRetry(() => h.db.transaction(async (tx) => {
      for (const c of setup) await executeCommand(tx, u, c);
    })));
    const run = (c: Command) => withDbRetry(() => h.db.transaction((tx) => executeCommand(tx, u, c)));
    await run({ type: "label.delete", id: ids.label } as Command);
    expect(await count("task_labels", `label_id = '${ids.label}'`)).toBe(0);
    await run({ type: "category.delete", id: ids.category } as Command);
    expect(await count("tasks", `category_id = '${ids.category}'`)).toBe(0);
    await run({ type: "project.delete", id: ids.project } as Command);
    expect(await count("tasks", `user_id = '${u}'`)).toBe(3);
    expect(await count("goal_projects", `project_id = '${ids.project}'`)).toBe(0);
    await run({ type: "task.delete", id: ids.task } as Command);
    expect(await count("tasks", `user_id = '${u}'`)).toBe(0);
    expect(await count("checklist_items", `task_id IN ('${ids.task}','${ids.sub}','${ids.subsub}')`)).toBe(0);
    const [focus] = await h.db.select().from(s.focusSessions).where(eq(s.focusSessions.id, ids.focus));
    expect(focus.taskId).toBeNull();
    await run({ type: "habit.delete", id: ids.habit } as Command);
    await run({ type: "goal.delete", id: ids.goal } as Command);
    expect(await count("habit_logs", `habit_id = '${ids.habit}'`)).toBe(0);
    expect(await count("milestones", `goal_id = '${ids.goal}'`)).toBe(0);
    await withDbRetry(() => h.db.transaction((tx) => deleteAccount(tx, u)));
    const orphans = await count("tasks", "user_id NOT IN (SELECT id FROM users)") + await count("checklist_items", "task_id NOT IN (SELECT id FROM tasks)") + await count("task_labels", "task_id NOT IN (SELECT id FROM tasks) OR label_id NOT IN (SELECT id FROM labels)") + await count("habit_logs", "habit_id NOT IN (SELECT id FROM habits)") + await count("milestones", "goal_id NOT IN (SELECT id FROM goals)") + await count("goal_projects", "goal_id NOT IN (SELECT id FROM goals) OR project_id NOT IN (SELECT id FROM projects)") + await count("focus_sessions", "user_id NOT IN (SELECT id FROM users)");
    expect(orphans).toBe(0);
    note(`explicit deletes: task tree, project, category, label, habit, goal, account: no orphans (setup transaction of ${setup.length} commands took ${setupMs} ms)`);
  });

  it("a failed transaction leaves nothing behind", async () => {
    const u = await newUser();
    const id = randomUUID();
    await expect(h.db.transaction(async (tx) => {
      await executeCommand(tx, u, { type: "project.create", data: { id, name: "rollback", createdAt: at() } } as Command);
      throw new Error("intentional");
    })).rejects.toThrow("intentional");
    expect(await count("projects", `id = '${id}'`)).toBe(0);
    note("rollback: an intentionally failed transaction left no rows");
  });
});

describe("concurrency and transaction limits", () => {
  const instrumented = async (fn: () => Promise<void>) => {
    let attempts = 0;
    const t0 = performance.now();
    try {
      await withDbRetry(async () => {
        attempts++;
        await fn();
      });
      return { ok: true, attempts, ms: performance.now() - t0, error: "" };
    } catch (e) {
      return { ok: false, attempts, ms: performance.now() - t0, error: String((e as { code?: string }).code ?? (e as Error).message).slice(0, 60) };
    }
  };
  const summarise = (label: string, rs: { ok: boolean; attempts: number; ms: number; error: string }[]) => {
    const failed = rs.filter((r) => !r.ok);
    note(`${label}: ${rs.length - failed.length}/${rs.length} ok; retries ${rs.reduce((a, r) => a + r.attempts - 1, 0)}; latency median ${Math.round(median(rs.map((r) => r.ms)))} ms, max ${Math.round(Math.max(...rs.map((r) => r.ms)))} ms${failed.length ? `; errors: ${[...new Set(failed.map((f) => f.error))].join(", ")}` : ""}`);
  };

  it("concurrent reads", async () => {
    const rs = await Promise.all(Array.from({ length: 10 }, () => instrumented(async () => void (await h.db.select().from(s.users).limit(5)))));
    summarise("10 concurrent reads", rs);
    expect(rs.every((r) => r.ok)).toBe(true);
  });

  it("concurrent write transactions from one user, applied exactly once", async () => {
    const u = await newUser();
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => instrumented(() => h.db.transaction(async (tx) => {
      await executeCommand(tx, u, { type: "label.create", data: { id: `rl-${u}-${i}`, name: `L${i}`, color: "#000000" } } as Command);
      await bumpVersion(tx, u);
    }))));
    summarise("10 concurrent write transactions, one user", rs);
    expect(rs.every((r) => r.ok)).toBe(true);
    expect(await count("labels", `user_id = '${u}'`)).toBe(10);
    const [row] = await h.db.select({ v: s.users.dataVersion }).from(s.users).where(eq(s.users.id, u));
    expect(row.v).toBe(10);
  });

  it("two users writing separate records, with reads mixed in, from two clients", async () => {
    const second = await createDb(target.url, target.token);
    const [a, b] = [await newUser(), await newUser()];
    const write = (db: Holder, u: string, i: number) => instrumented(() => db.db.transaction(async (tx) => {
      await executeCommand(tx, u, { type: "project.create", data: { id: `rp-${u}-${i}`, name: `P${i}`, createdAt: at() } } as Command);
      await bumpVersion(tx, u);
    }));
    const read = (db: Holder) => instrumented(async () => void (await db.db.select().from(s.projects).limit(10)));
    const rs = await Promise.all([...Array.from({ length: 5 }, (_, i) => write(h, a, i)), ...Array.from({ length: 5 }, (_, i) => write(second, b, i)), ...Array.from({ length: 6 }, (_, i) => read(i % 2 ? h : second))]);
    summarise("mixed: 10 writes (2 users, 2 clients) + 6 reads", rs);
    second.client.close();
    expect(rs.every((r) => r.ok)).toBe(true);
    expect(await count("projects", `user_id = '${a}'`)).toBe(5);
    expect(await count("projects", `user_id = '${b}'`)).toBe(5);
  });

  it("more transactions than the client's connection limit", async () => {
    const u = await newUser();
    const raw: string[] = [];
    const rs = await Promise.all(Array.from({ length: 25 }, (_, i) => instrumented(async () => {
      try {
        await h.db.transaction(async (tx) => {
          await executeCommand(tx, u, { type: "label.create", data: { id: `rx-${u}-${i}`, name: `X${i}`, color: "#000000" } } as Command);
        });
      } catch (e) {
        raw.push(String((e as { code?: string }).code ?? (e as Error).message).slice(0, 40));
        throw e;
      }
    })));
    summarise("25 concurrent transactions on one client", rs);
    note(`   transient errors seen before retry: ${raw.length ? [...new Set(raw)].join(", ") + ` (x${raw.length})` : "none"}; all recognised as retryable: ${raw.every((r) => isTransientDbError({ code: r, message: r }))}`);
    expect(await count("labels", `user_id = '${u}'`)).toBe(rs.filter((r) => r.ok).length);
  });

  it("a transaction left idle past the provider's limit is rolled back", async () => {
    const u = await newUser();
    const quick = await h.client.transaction("write");
    await quick.execute({ sql: "INSERT INTO labels (id, user_id, name, color) VALUES (?, ?, 'quick', '#000000')", args: [randomUUID(), u] });
    await new Promise((r) => setTimeout(r, 3000));
    const quickResult = await quick.commit().then(() => "committed", (e) => `failed: ${String(e.code ?? e.message).slice(0, 50)}`);
    const slow = await h.client.transaction("write");
    await slow.execute({ sql: "INSERT INTO labels (id, user_id, name, color) VALUES (?, ?, 'slow', '#000000')", args: [randomUUID(), u] });
    await new Promise((r) => setTimeout(r, 12000));
    const slowResult = await slow.commit().then(() => "committed", (e) => `failed: ${String(e.code ?? e.message).slice(0, 60)}`);
    try {
      slow.close();
    } catch {
      /* already closed by the server */
    }
    const kept = await h.db.select({ name: s.labels.name }).from(s.labels).where(eq(s.labels.userId, u));
    note(`transaction limits: 3 s idle -> ${quickResult}; 12 s idle -> ${slowResult}; rows kept: ${kept.map((k) => k.name).join(", ") || "none"}`);
    expect(kept.map((k) => k.name)).not.toContain("slow");
  });
});

describe("seeding", () => {
  it("is refused without confirmation, replaces only demo accounts, and repeats identically", async () => {
    const friend = await newUser();
    const friendProject = randomUUID();
    await withDbRetry(() => h.db.transaction((tx) => executeCommand(tx, friend, { type: "project.create", data: { id: friendProject, name: "Friend's own", createdAt: at() } } as Command)));
    const before = JSON.stringify(await h.db.select().from(s.users).where(eq(s.users.id, friend)));
    const seed = (args: string[]) => {
      const t0 = Date.now();
      const r = spawnSync("npx", ["tsx", "--env-file=.env.remote-test", "scripts/seed.mts", ...args], { encoding: "utf8", shell: true, timeout: 45 * 60000 });
      return { code: r.status, out: `${r.stdout}\n${r.stderr}`, ms: Date.now() - t0 };
    };
    expect(seed([]).code).toBe(1);
    expect(seed(["--remote", "--confirm-host=wrong.turso.io"]).code).toBe(1);
    const totals = async () => (await h.client.execute("SELECT (SELECT count(*) FROM users WHERE email LIKE '%@demo.taskflow.test') demo, (SELECT count(*) FROM tasks WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@demo.taskflow.test')) tasks, (SELECT count(*) FROM habit_logs) logs, (SELECT count(*) FROM checklist_items) checklist, (SELECT count(*) FROM focus_sessions WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@demo.taskflow.test')) focus")).rows[0];
    const first = seed(["--remote", `--confirm-host=${target.host}`]);
    expect(first.code, first.out).toBe(0);
    const t1 = await totals();
    const second = seed(["--remote", `--confirm-host=${target.host}`]);
    expect(second.code, second.out).toBe(0);
    expect(second.out).toMatch(/Removed 5 existing demo account/);
    const t2 = await totals();
    expect(Number(t1.demo)).toBe(5);
    expect(t2).toEqual(t1);
    expect(JSON.stringify(await h.db.select().from(s.users).where(eq(s.users.id, friend)))).toBe(before);
    expect(await count("projects", `id = '${friendProject}'`)).toBe(1);
    note(`seed: refused without/with wrong confirmation; run 1 ${Math.round(first.ms / 1000)} s, run 2 ${Math.round(second.ms / 1000)} s; identical totals ${JSON.stringify(t2)}; ordinary account unchanged`);
  }, 100 * 60000);
});

describe("authentication on Turso", () => {
  const ENV = ["TASKFLOW_REGISTRATION", "TASKFLOW_REGISTRATION_INVITE_CODE"] as const;
  const resetEnv = () => ENV.forEach((k) => delete process.env[k]);

  it("registration: closed by default on a remote database, invite code enforced", async () => {
    resetEnv();
    jar.clear();
    const closed = await authReq("register", { name: "R", email: testEmail(), password: PASSWORD }, ip());
    expect(closed.status).toBe(403);
    process.env.TASKFLOW_REGISTRATION_INVITE_CODE = `code-${randomUUID()}`;
    const code = process.env.TASKFLOW_REGISTRATION_INVITE_CODE;
    expect((await authReq("register", { name: "R", email: testEmail(), password: PASSWORD, inviteCode: "wrong" }, ip())).status).toBe(403);
    const email = testEmail();
    jar.clear();
    const [ok, ms] = await timed(() => authReq("register", { name: "R", email, password: PASSWORD, inviteCode: code }, ip()));
    expect(ok.status).toBe(201);
    expect(await ok.text()).not.toContain(code);
    process.env.TASKFLOW_REGISTRATION = "closed";
    expect((await authReq("register", { name: "R", email: testEmail(), password: PASSWORD, inviteCode: code }, ip())).status).toBe(403);
    jar.clear();
    expect((await authReq("login", { email, password: PASSWORD }, ip())).status).toBe(200);
    resetEnv();
    note(`registration: closed by default, wrong code 403, right code 201 (${ms} ms incl. password hashing), closed 403; existing user signs in while closed`);
  });

  it("sign-in, database session, sign-out, password reset ends sessions", async () => {
    process.env.TASKFLOW_REGISTRATION_INVITE_CODE = "x-remote";
    jar.clear();
    const email = testEmail();
    const reg = await authReq("register", { name: "R", email, password: PASSWORD, inviteCode: "x-remote" }, ip());
    const { recoveryKey } = await reg.json();
    resetEnv();
    jar.clear();
    const [login, loginMs] = await timed(() => authReq("login", { email, password: PASSWORD }, ip()));
    expect(login.status).toBe(200);
    const token = jar.get("tf_session")!;
    const [res, dataMs] = await timed(() => loadData());
    expect(res.status).toBe(200);
    // A brand-new client (another serverless instance) sees the same session.
    const other = await createDb(target.url, target.token);
    const sessions = await other.db.select().from(s.sessions).where(eq(s.sessions.userId, (await res.json()).user.id));
    other.client.close();
    expect(sessions.length).toBeGreaterThan(0);
    expect((await authReq("logout", {})).status).toBe(200);
    jar.set("tf_session", token);
    expect((await loadData()).status).toBe(401);
    // Recovery resets the password and ends every other session.
    jar.clear();
    await authReq("login", { email, password: PASSWORD }, ip());
    const oldToken = jar.get("tf_session")!;
    jar.clear();
    expect((await authReq("recover", { email, recoveryKey, password: "a-new-remote-password" }, ip())).status).toBe(200);
    jar.set("tf_session", oldToken);
    expect((await loadData()).status).toBe(401);
    note(`sessions: login ${loginMs} ms, first data load ${dataMs} ms; session visible from a second client; logout and password reset invalidate old sessions`);
  });

  it("rate-limit counters are exact across separate clients", async () => {
    const clients = [h, await createDb(target.url, target.token), await createDb(target.url, target.token)];
    const limit = { key: `ip:remote-test:${randomUUID()}`, max: 100, windowMs: 60000 };
    const rs = await Promise.allSettled(Array.from({ length: 15 }, (_, i) => withDbRetry(() => countHit(clients[i % 3].db, limit))));
    const [row] = await h.db.select().from(s.loginAttempts).where(eq(s.loginAttempts.key, limit.key));
    clients.slice(1).forEach((c) => c.client.close());
    note(`rate limit: 15 concurrent hits from 3 clients -> counter ${row.count} (${rs.filter((r) => r.status === "rejected").length} failed)`);
    expect(row.count).toBe(15);
    expect(await underLimit(h.db, { ...limit, max: 15 })).toBe(false);
  });

  it("concurrent wrong passwords cannot get past the per-address limit", async () => {
    const addr = ip();
    const email = testEmail();
    const rs = await Promise.all(Array.from({ length: 25 }, () => authReq("login", { email, password: "nope" }, addr)));
    const statuses = rs.map((r) => r.status);
    const after = await authReq("login", { email, password: "nope" }, addr);
    note(`throttle: 25 concurrent failures from one address -> ${statuses.filter((s) => s === 401).length}x 401, ${statuses.filter((s) => s === 429).length}x 429; next attempt ${after.status}`);
    // One account guessed from one address: the stricter per-account limit (10) applies first.
    expect(statuses.filter((s) => s === 401)).toHaveLength(10);
    expect(statuses.filter((s) => s === 429)).toHaveLength(15);
    expect(after.status).toBe(429);
    // Different accounts from one address: the per-address limit (20) applies.
    const addr2 = ip();
    const spread = (await Promise.all(Array.from({ length: 25 }, () => authReq("login", { email: testEmail(), password: "nope" }, addr2)))).map((r) => r.status);
    note(`throttle: 25 concurrent failures, 25 accounts, one address -> ${spread.filter((s) => s === 401).length}x 401, ${spread.filter((s) => s === 429).length}x 429`);
    expect(spread.filter((s) => s === 401)).toHaveLength(20);
    expect(spread.filter((s) => s === 429)).toHaveLength(5);
  });

  it("shared demo accounts are read-only: no sign-in changes, deletion, data changes or restores", async () => {
    jar.clear();
    const login = await authReq("login", { email: "ben@demo.taskflow.test", password: "taskflow-demo" }, ip());
    expect(login.status).toBe(200);
    for (const [action, body] of [["change-password", { currentPassword: "taskflow-demo", newPassword: "hijack-123456" }], ["change-email", { password: "taskflow-demo", email: testEmail() }], ["new-recovery-key", { password: "taskflow-demo" }], ["delete-account", { password: "taskflow-demo" }]] as const) {
      expect((await authReq(action, body)).status, action).toBe(403);
    }
    const change = await send([{ type: "task.create", data: { id: randomUUID(), title: "remote demo write", createdAt: at() } }]);
    expect(change.status).toBe(403);
    expect((await change.json()).code).toBe("read_only");
    const restore = await backup.POST(new Request("http://localhost/api/backup?mode=replace", { method: "POST", headers: headers("203.0.113.10"), body: "{}" }));
    expect(restore.status).toBe(403);
    note("demo accounts: password, email, recovery key, deletion, changes and restore all refused (403)");
  });
});

describe("authorization and the commands route on Turso", () => {
  it("cross-account writes are ignored and the route reports results per command", async () => {
    process.env.TASKFLOW_REGISTRATION_INVITE_CODE = "x-remote";
    jar.clear();
    await authReq("register", { name: "A", email: testEmail(), password: PASSWORD, inviteCode: "x-remote" }, ip());
    const taskId = randomUUID();
    const [create, createMs] = await timed(() => send([{ type: "task.create", data: { id: taskId, title: "A's task", createdAt: at() } }]));
    expect((await create.json()).results[0].ok).toBe(true);
    jar.clear();
    await authReq("register", { name: "B", email: testEmail(), password: PASSWORD, inviteCode: "x-remote" }, ip());
    delete process.env.TASKFLOW_REGISTRATION_INVITE_CODE;
    await send([{ type: "task.update", id: taskId, patch: { title: "hacked" }, at: at() }, { type: "task.delete", id: taskId }, { type: "task.create", data: { id: taskId, title: "hijack", createdAt: at() } }]);
    const [task] = await h.db.select().from(s.tasks).where(eq(s.tasks.id, taskId));
    expect(task.title).toBe("A's task");
    note(`authorization: another account could not update, delete or take over a task (single command round trip ${createMs} ms)`);
  });
});

describe("backup and restore on Turso", () => {
  it("exports only the user's data, restores atomically, rejects bad and oversized input", async () => {
    process.env.TASKFLOW_REGISTRATION_INVITE_CODE = "x-remote";
    jar.clear();
    await authReq("register", { name: "Backup", email: testEmail(), password: PASSWORD, inviteCode: "x-remote" }, ip());
    delete process.env.TASKFLOW_REGISTRATION_INVITE_CODE;
    const restore = (body: string, mode = "replace") => backup.POST(new Request(`http://localhost/api/backup?mode=${mode}`, { method: "POST", headers: headers("203.0.113.10"), body }));
    const exportNow = async () => timed(async () => (await backup.GET(new Request("http://localhost/api/backup", { headers: headers("203.0.113.10") }))).text());

    for (const size of [25, 150]) {
      const project = randomUUID();
      const cmds: unknown[] = [{ type: "project.create", data: { id: project, name: `P${size}`, createdAt: at() } }];
      for (let i = 0; i < size; i++) cmds.push({ type: "task.create", data: { id: randomUUID(), title: `task ${i}`, createdAt: at(), projectId: project, checklist: [{ id: randomUUID(), text: "step", done: false }] } });
      for (let i = 0; i < cmds.length; i += 50) await send(cmds.slice(i, i + 50));
      const [file, exportMs] = await exportNow();
      const parsed = JSON.parse(file);
      const myId = (await (await loadData()).json()).user.id;
      expect(parsed.userId).toBe(myId);
      const tasksBefore = parsed.data.tasks.length;
      await send([{ type: "project.create", data: { id: randomUUID(), name: "added after export", createdAt: at() } }]);
      const [res, restoreMs] = await timed(() => restore(file));
      const body = await res.json();
      const snap = await (await loadData()).json();
      note(`backup ${tasksBefore} tasks (${Math.round(file.length / 1024)} KB): export ${exportMs} ms; replace-restore ${res.status} in ${restoreMs} ms${res.status !== 200 ? ` (${body.error})` : ""}; after: ${snap.tasks.length} tasks, extra project ${snap.projects.some((p: { name: string }) => p.name === "added after export") ? "still there" : "gone"}`);
      if (res.status === 200) expect(snap.tasks.length).toBe(tasksBefore);
      else expect(snap.projects.some((p: { name: string }) => p.name === "added after export")).toBe(true); // failed restore changed nothing
    }

    // Invalid record at the end: nothing may change.
    const [file] = await exportNow();
    const before = (await (await loadData()).json()).tasks.length;
    const broken = JSON.parse(file);
    broken.data.tasks.push({ id: randomUUID(), title: "bad", projectId: randomUUID(), createdAt: at(), updatedAt: at(), status: "todo", priority: 0, labelIds: [], checklist: [], parentId: null, categoryId: null });
    const bad = await restore(JSON.stringify(broken));
    expect(bad.status).toBeGreaterThanOrEqual(400);
    expect((await (await loadData()).json()).tasks.length).toBe(before);
    // Over the hosted limit: rejected before anything is read into the database.
    const huge = await restore(JSON.stringify({ ...JSON.parse(file), padding: "x".repeat(4 * 1024 * 1024 + 10) }));
    expect(huge.status).toBe(413);
    expect((await (await loadData()).json()).tasks.length).toBe(before);
    note(`backup: invalid record -> ${bad.status}, nothing changed; 4 MB+ body -> 413, nothing changed`);
  }, 30 * 60000);
});

describe("performance of representative requests", () => {
  it("measures a seeded persona's main requests", async () => {
    jar.clear();
    const [, login] = await timed(() => authReq("login", { email: "daniel@demo.taskflow.test", password: "taskflow-demo" }, ip()));
    const loads: number[] = [];
    let size = 0;
    for (let i = 0; i < 3; i++) {
      const [res, ms] = await timed(() => loadData());
      size = (await res.text()).length;
      loads.push(ms);
    }
    // Demo accounts are read-only, so writes are timed on a throwaway test account instead.
    process.env.TASKFLOW_REGISTRATION_INVITE_CODE = "x-remote-perf";
    jar.clear();
    await authReq("register", { name: "Perf", email: testEmail(), password: PASSWORD, inviteCode: "x-remote-perf" }, ip());
    delete process.env.TASKFLOW_REGISTRATION_INVITE_CODE;
    const id = randomUUID();
    const [, create] = await timed(() => send([{ type: "task.create", data: { id, title: "perf check", createdAt: at() } }]));
    const [, update] = await timed(() => send([{ type: "task.update", id, patch: { title: "perf check 2", status: "done", completedAt: at() }, at: at() }]));
    const [, del] = await timed(() => send([{ type: "task.delete", id }]));
    const batch = Array.from({ length: 10 }, (_, i) => ({ type: "task.create", data: { id: randomUUID(), title: `batch ${i}`, createdAt: at() } }));
    const [, batchMs] = await timed(() => send(batch));
    await send(batch.map((b) => ({ type: "task.delete", id: (b.data as { id: string }).id })));
    const [, exportMs] = await timed(async () => (await backup.GET(new Request("http://localhost/api/backup", { headers: headers("203.0.113.10") }))).text());
    note(`performance (this PC -> Mumbai): login ${login} ms; full data load ${median(loads)} ms (${Math.round(size / 1024)} KB, 14 parallel queries); create ${create} ms; update ${update} ms; delete ${del} ms; 10 commands in one request ${batchMs} ms; export ${exportMs} ms`);
  });
});

describe("final state", () => {
  it("the disposable database holds only test data", async () => {
    const users = (await h.client.execute("SELECT email FROM users")).rows.map((r) => String(r.email));
    expect(users.every(isTestEmail)).toBe(true);
  });
});
