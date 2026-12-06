import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The real auth, commands, data and backup route handlers against a throwaway database,
 * with a cookie jar standing in for the browser.
 */
const dir = mkdtempSync(path.join(tmpdir(), "taskflow-auth-"));
process.env.DATABASE_URL = `file:${path.join(dir, "auth.db").replace(/\\/g, "/")}`;

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

const auth = await import("@/app/api/auth/[action]/route");
const commands = await import("@/app/api/commands/route");
const data = await import("@/app/api/data/route");
const backup = await import("@/app/api/backup/route");
const { getDb, schema: s } = await import("@/db");
const { hashSecret } = await import("@/lib/server/auth");
const { clientKey } = await import("@/lib/server/rate-limit");
const { eq, like } = await import("drizzle-orm");

const headers = (ip: string) => ({ "content-type": "application/json", host: "localhost", origin: "http://localhost", "x-forwarded-for": ip });
const authReq = (action: string, body: unknown, ip = "10.0.0.1") =>
  auth.POST(new Request(`http://localhost/api/auth/${action}`, { method: "POST", headers: headers(ip), body: JSON.stringify(body) }), { params: Promise.resolve({ action }) });
const send = (cmds: unknown[]) => commands.POST(new Request("http://localhost/api/commands", { method: "POST", headers: headers("10.0.0.1"), body: JSON.stringify({ commands: cmds }) }));
const snapshot = async () => (await data.GET(new Request("http://localhost/api/data", { headers: headers("10.0.0.1") }))).json();
const uniqueIp = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const newEmail = () => `${randomUUID()}@example.test`;
const PASSWORD = "correct-horse-battery";

async function register(email = newEmail(), extra: Record<string, unknown> = {}, ip = uniqueIp()) {
  jar.clear();
  return authReq("register", { name: "Person", email, password: PASSWORD, ...extra }, ip);
}

const ENV_KEYS = ["TASKFLOW_REGISTRATION", "TASKFLOW_REGISTRATION_INVITE_CODE"] as const;
afterEach(() => {
  for (const k of ENV_KEYS) delete process.env[k];
  jar.clear();
});
beforeAll(async () => {
  await getDb(); // migrates the throwaway database
});
afterAll(() => {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    /* Windows may hold the file briefly; the temp folder is cleaned by the OS. */
  }
});

describe("registration", () => {
  it("is open for a local database, as before", async () => {
    const res = await register();
    expect(res.status).toBe(201);
    expect((await res.json()).recoveryKey).toMatch(/^[A-Z0-9x]{4}-/);
  });

  it("requires the exact invite code when one is configured, and never reveals it", async () => {
    process.env.TASKFLOW_REGISTRATION_INVITE_CODE = "friends-2026";
    const missing = await register();
    expect(missing.status).toBe(403);
    const wrong = await register(newEmail(), { inviteCode: "friends-2025" });
    expect(wrong.status).toBe(403);
    const wrongBody = await wrong.text();
    expect(wrongBody).not.toContain("friends-2026");
    const right = await register(newEmail(), { inviteCode: "friends-2026" });
    expect(right.status).toBe(201);
    expect(await right.text()).not.toContain("friends-2026");
  });

  it("can be closed without affecting existing accounts", async () => {
    const email = newEmail();
    expect((await register(email)).status).toBe(201);
    process.env.TASKFLOW_REGISTRATION = "closed";
    process.env.TASKFLOW_REGISTRATION_INVITE_CODE = "friends-2026";
    expect((await register(newEmail(), { inviteCode: "friends-2026" })).status).toBe(403);
    jar.clear();
    expect((await authReq("login", { email, password: PASSWORD })).status).toBe(200);
  });

  it("limits attempts from one address", async () => {
    const ip = uniqueIp();
    process.env.TASKFLOW_REGISTRATION_INVITE_CODE = "friends-2026";
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await register(newEmail(), { inviteCode: "guess" }, ip)).status);
    expect(statuses.slice(0, 10).every((s) => s === 403)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe("sign-in, sessions and throttling", () => {
  it("signs in, keeps the session across requests, and logs out completely", async () => {
    const email = newEmail();
    await register(email);
    jar.clear();
    expect((await authReq("login", { email, password: "wrong-password" })).status).toBe(401);
    expect((await authReq("login", { email, password: PASSWORD })).status).toBe(200);
    expect(jar.get("tf_session")).toBeTruthy();
    expect((await snapshot()).user.email).toBe(email);
    const token = jar.get("tf_session")!;
    expect((await authReq("logout", {})).status).toBe(200);
    jar.set("tf_session", token); // replaying the old cookie must not work
    expect((await data.GET(new Request("http://localhost/api/data", { headers: headers("10.0.0.1") }))).status).toBe(401);
  });

  it("blocks an address after repeated failures, without blocking others", async () => {
    const email = newEmail();
    await register(email);
    jar.clear();
    const ip = uniqueIp();
    for (let i = 0; i < 20; i++) await authReq("login", { email: newEmail(), password: "nope" }, ip);
    expect((await authReq("login", { email, password: PASSWORD }, ip)).status).toBe(429);
    expect((await authReq("login", { email, password: PASSWORD }, uniqueIp())).status).toBe(200);
  });

  it("locks an account after repeated failures from many addresses", async () => {
    const email = newEmail();
    await register(email);
    jar.clear();
    for (let i = 0; i < 10; i++) await authReq("login", { email, password: "nope" }, uniqueIp());
    expect((await authReq("login", { email, password: PASSWORD }, uniqueIp())).status).toBe(429);
  });

  it("a burst of simultaneous guesses cannot get past the per-address limit", async () => {
    // Regression: checking before counting let all 25 parallel guesses through on Turso.
    const addr = uniqueIp();
    const statuses = (await Promise.all(Array.from({ length: 25 }, () => authReq("login", { email: newEmail(), password: "nope" }, addr)))).map((r) => r.status);
    expect(statuses.filter((s) => s === 401)).toHaveLength(20);
    expect(statuses.filter((s) => s === 429)).toHaveLength(5);
  });

  it("a successful sign-in does not use up the address allowance", async () => {
    const email = newEmail();
    await register(email);
    const addr = uniqueIp();
    for (let i = 0; i < 25; i++) {
      jar.clear();
      expect((await authReq("login", { email, password: PASSWORD }, addr)).status).toBe(200);
    }
  });

  it("counts concurrent failures exactly", async () => {
    const ip = uniqueIp();
    await Promise.all(Array.from({ length: 12 }, () => authReq("login", { email: newEmail(), password: "nope" }, ip)));
    const db = await getDb();
    const key = `ip:login:${clientKey(new Request("http://x", { headers: { "x-forwarded-for": ip } }))}`;
    const [row] = await db.select().from(s.loginAttempts).where(eq(s.loginAttempts.key, key));
    expect(row.count).toBe(12);
  });
});

describe("shared demo accounts", () => {
  const demoEmail = "aisha@demo.taskflow.test";
  beforeAll(async () => {
    const db = await getDb();
    await db.insert(s.users).values({ id: randomUUID(), email: demoEmail, name: "Aisha Khan", passwordHash: await hashSecret("taskflow-demo"), recoveryHash: await hashSecret(randomUUID()), settings: {} });
  });

  it("cannot be locked out by strangers guessing passwords", async () => {
    for (let i = 0; i < 12; i++) await authReq("login", { email: demoEmail, password: "guess" }, uniqueIp());
    expect((await authReq("login", { email: demoEmail, password: "taskflow-demo" }, uniqueIp())).status).toBe(200);
  });

  it("cannot have their sign-in details changed or be deleted", async () => {
    jar.clear();
    expect((await authReq("login", { email: demoEmail, password: "taskflow-demo" }, uniqueIp())).status).toBe(200);
    expect((await authReq("change-password", { currentPassword: "taskflow-demo", newPassword: "hijacked-123" })).status).toBe(403);
    expect((await authReq("change-email", { password: "taskflow-demo", email: newEmail() })).status).toBe(403);
    expect((await authReq("new-recovery-key", { password: "taskflow-demo" })).status).toBe(403);
    expect((await authReq("delete-account", { password: "taskflow-demo" })).status).toBe(403);
    jar.clear();
    expect((await authReq("login", { email: demoEmail, password: "taskflow-demo" }, uniqueIp())).status).toBe(200);
  });
});

describe("authorization between accounts", () => {
  it("one account cannot read, change or delete another's records, even with their ids", async () => {
    const at = new Date().toISOString();
    await register();
    const projectId = randomUUID(), taskId = randomUUID(), habitId = randomUUID(), goalId = randomUUID();
    const created = await send([
      { type: "project.create", data: { id: projectId, name: "A's project", createdAt: at } },
      { type: "task.create", data: { id: taskId, title: "A's task", createdAt: at, projectId } },
      { type: "habit.create", data: { id: habitId, name: "A's habit", createdAt: at } },
      { type: "goal.create", data: { id: goalId, title: "A's goal", createdAt: at } },
    ]);
    expect((await created.json()).results.every((r: { ok: boolean }) => r.ok)).toBe(true);

    await register(); // now signed in as B
    const b = await snapshot();
    expect(JSON.stringify(b)).not.toContain("A's");
    await send([
      { type: "task.update", id: taskId, patch: { title: "hacked" }, at },
      { type: "project.update", id: projectId, patch: { name: "hacked" } },
      { type: "habit.delete", id: habitId },
      { type: "goal.delete", id: goalId },
      { type: "task.delete", id: taskId },
      // Creating with someone else's id must not take their record over.
      { type: "task.create", data: { id: taskId, title: "hijack", createdAt: at } },
      // Nor may a new record point at someone else's project.
      { type: "task.create", data: { id: randomUUID(), title: "attach", createdAt: at, projectId } },
    ]);
    const db = await getDb();
    const [task] = await db.select().from(s.tasks).where(eq(s.tasks.id, taskId));
    expect(task.title).toBe("A's task");
    expect((await db.select().from(s.projects).where(eq(s.projects.id, projectId)))[0].name).toBe("A's project");
    expect(await db.select().from(s.habits).where(eq(s.habits.id, habitId))).toHaveLength(1);
    expect(await db.select().from(s.goals).where(eq(s.goals.id, goalId))).toHaveLength(1);
    expect(await db.select().from(s.tasks).where(like(s.tasks.title, "attach"))).toHaveLength(0);
  });
});

describe("backup and restore", () => {
  it("restores exactly, and a restore that fails part-way changes nothing", async () => {
    const at = new Date().toISOString();
    await register();
    await send([{ type: "project.create", data: { id: randomUUID(), name: "Kept", createdAt: at } }]);
    const file = await (await backup.GET(new Request("http://localhost/api/backup", { headers: headers("10.0.0.1") }))).text();

    await send([{ type: "project.create", data: { id: randomUUID(), name: "Added later", createdAt: at } }]);
    const restore = (body: string) => backup.POST(new Request("http://localhost/api/backup?mode=replace", { method: "POST", headers: headers("10.0.0.1"), body }));
    expect((await restore(file)).status).toBe(200);
    let names = (await snapshot()).projects.map((p: { name: string }) => p.name);
    expect(names).toEqual(["Kept"]);

    // A backup whose last record is invalid: everything before it must be rolled back too.
    const broken = JSON.parse(file);
    broken.data.tasks.push({ id: randomUUID(), title: "points nowhere", projectId: randomUUID(), createdAt: at, updatedAt: at, status: "todo", priority: 0, labelIds: [], checklist: [], parentId: null, categoryId: null });
    broken.data.projects.push({ ...broken.data.projects[0], id: randomUUID(), name: "Should not appear" });
    const res = await restore(JSON.stringify(broken));
    expect(res.status).toBeGreaterThanOrEqual(400);
    names = (await snapshot()).projects.map((p: { name: string }) => p.name);
    expect(names).toEqual(["Kept"]);
  });

  it("requires a signed-in user", async () => {
    jar.clear();
    expect((await backup.GET(new Request("http://localhost/api/backup", { headers: headers("10.0.0.1") }))).status).toBe(401);
    expect((await backup.POST(new Request("http://localhost/api/backup", { method: "POST", headers: headers("10.0.0.1"), body: "{}" }))).status).toBe(401);
  });
});
