import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Shared demo accounts are read-only on the server, whatever the client does. The real route
 * handlers run against a throwaway SQLite database (never data/taskflow.db, never Turso), with a
 * cookie jar standing in for the browser.
 */
const dir = mkdtempSync(path.join(tmpdir(), "taskflow-readonly-"));
process.env.DATABASE_URL = `file:${path.join(dir, "readonly.db").replace(/\\/g, "/")}`;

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
const { eq } = await import("drizzle-orm");

const DEMO_EMAIL = "ben@demo.taskflow.test";
const PASSWORD = "correct-horse-battery";
const at = () => new Date().toISOString();
const ip = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const headers = (extra: Record<string, string> = {}) => ({ "content-type": "application/json", host: "localhost", origin: "http://localhost", "x-forwarded-for": ip(), ...extra });

const authReq = (action: string, body: unknown) =>
  auth.POST(new Request(`http://localhost/api/auth/${action}`, { method: "POST", headers: headers(), body: JSON.stringify(body) }), { params: Promise.resolve({ action }) });
const send = (cmds: unknown[], extra: Record<string, string> = {}, url = "http://localhost/api/commands", body?: unknown) =>
  commands.POST(new Request(url, { method: "POST", headers: headers(extra), body: JSON.stringify(body ?? { commands: cmds }) }));
const restore = (file: unknown, mode: "merge" | "replace") =>
  backup.POST(new Request(`http://localhost/api/backup?mode=${mode}`, { method: "POST", headers: headers(), body: JSON.stringify(file) }));
const read = async () => (await data.GET(new Request("http://localhost/api/data", { headers: headers() }))).json();

async function signIn(email: string) {
  jar.clear();
  const res = await authReq("login", { email, password: PASSWORD });
  expect(res.status).toBe(200);
}

/** Every row the account owns, so "nothing changed" means exactly that. */
async function fingerprint(userId: string) {
  const db = await getDb();
  const [user] = await db.select({ email: s.users.email, settings: s.users.settings, version: s.users.dataVersion, passwordHash: s.users.passwordHash, recoveryHash: s.users.recoveryHash }).from(s.users).where(eq(s.users.id, userId));
  const rows = await Promise.all([
    db.select().from(s.tasks).where(eq(s.tasks.userId, userId)),
    db.select().from(s.projects).where(eq(s.projects.userId, userId)),
    db.select().from(s.labels).where(eq(s.labels.userId, userId)),
    db.select().from(s.categories).where(eq(s.categories.userId, userId)),
    db.select().from(s.habits).where(eq(s.habits.userId, userId)),
    db.select({ habitId: s.habitLogs.habitId, date: s.habitLogs.date }).from(s.habitLogs).innerJoin(s.habits, eq(s.habitLogs.habitId, s.habits.id)).where(eq(s.habits.userId, userId)),
    db.select().from(s.goals).where(eq(s.goals.userId, userId)),
    db.select({ id: s.milestones.id, title: s.milestones.title, doneAt: s.milestones.doneAt, position: s.milestones.position }).from(s.milestones).innerJoin(s.goals, eq(s.milestones.goalId, s.goals.id)).where(eq(s.goals.userId, userId)),
    db.select().from(s.focusSessions).where(eq(s.focusSessions.userId, userId)),
    db.select().from(s.notifications).where(eq(s.notifications.userId, userId)),
    db.select().from(s.activity).where(eq(s.activity.userId, userId)),
  ]);
  return JSON.stringify({ user, rows });
}

const ids = { task: randomUUID(), project: randomUUID(), habit: randomUUID(), goal: randomUUID(), milestone: randomUUID(), label: randomUUID(), notification: randomUUID() };
let demoId = "";
let normalEmail = "";

/** One of each kind of change, aimed at the demo account's existing records. */
const everyKindOfChange = () => [
  { type: "task.create", data: { id: randomUUID(), title: "vandalism", createdAt: at() } },
  { type: "task.update", id: ids.task, patch: { title: "defaced", status: "done" }, at: at() },
  { type: "task.delete", id: ids.task },
  { type: "project.create", data: { id: randomUUID(), name: "spam", createdAt: at() } },
  { type: "project.update", id: ids.project, patch: { name: "defaced" } },
  { type: "project.delete", id: ids.project },
  { type: "label.create", data: { id: randomUUID(), name: "spam", color: "#000000" } },
  { type: "label.delete", id: ids.label },
  { type: "habit.create", data: { id: randomUUID(), name: "spam", createdAt: at() } },
  { type: "habit.update", id: ids.habit, patch: { name: "defaced" } },
  { type: "habit.log", habitId: ids.habit, date: "2026-01-02", done: true },
  { type: "habit.delete", id: ids.habit },
  { type: "goal.create", data: { id: randomUUID(), title: "spam", createdAt: at() } },
  { type: "goal.update", id: ids.goal, patch: { title: "defaced" } },
  { type: "milestone.create", data: { id: randomUUID(), goalId: ids.goal, title: "spam" } },
  { type: "milestone.update", id: ids.milestone, patch: { done: true } },
  { type: "milestone.delete", id: ids.milestone },
  { type: "goal.delete", id: ids.goal },
  { type: "focus.create", data: { id: randomUUID(), taskId: null, kind: "pomodoro", plannedSeconds: 1500, actualSeconds: 1500, completed: true, startedAt: at(), endedAt: at() } },
  { type: "notification.read", id: ids.notification, at: at() },
  { type: "notification.clear", at: at() },
  { type: "settings.update", name: "Defaced", settings: { theme: "light", weekStartsOn: 0 } },
];

beforeAll(async () => {
  await getDb(); // migrates the throwaway database
  // Build a "demo" account with real data: created as an ordinary account (so every command
  // path is exercised), then moved to a demo address directly in this throwaway database,
  // which is what `npm run db:seed` produces.
  jar.clear();
  const reg = await authReq("register", { name: "Ben Carter", email: `${randomUUID()}@example.test`, password: PASSWORD });
  expect(reg.status).toBe(201);
  const setup = await send([
    { type: "project.create", data: { id: ids.project, name: "Mobile app 2.0", createdAt: at() } },
    { type: "task.create", data: { id: ids.task, title: "Ship release", createdAt: at(), projectId: ids.project } },
    { type: "label.create", data: { id: ids.label, name: "urgent", color: "#c4a37a" } },
    { type: "habit.create", data: { id: ids.habit, name: "Run", createdAt: at() } },
    { type: "habit.log", habitId: ids.habit, date: "2026-01-01", done: true },
    { type: "goal.create", data: { id: ids.goal, title: "Launch", createdAt: at() } },
    { type: "milestone.create", data: { id: ids.milestone, goalId: ids.goal, title: "Beta" } },
    { type: "notification.create", data: { id: ids.notification, type: "system", title: "Hello", body: "Welcome", href: null, dedupeKey: "hello", createdAt: at() } },
  ]);
  expect((await setup.json()).results.every((r: { ok: boolean }) => r.ok)).toBe(true);
  const db = await getDb();
  demoId = (await read()).user.id;
  await db.update(s.users).set({ email: DEMO_EMAIL }).where(eq(s.users.id, demoId));

  normalEmail = `${randomUUID()}@example.test`;
  jar.clear();
  expect((await authReq("register", { name: "Normal", email: normalEmail, password: PASSWORD })).status).toBe(201);
});

afterAll(() => {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    /* Windows may hold the file briefly; the temp folder is cleaned by the OS. */
  }
});

describe("a shared demo account", () => {
  beforeEach(() => signIn(DEMO_EMAIL));

  it("can read all of its data, flagged read-only, and download a backup", async () => {
    const snap = await read();
    expect(snap.user.email).toBe(DEMO_EMAIL);
    expect(snap.user.readOnly).toBe(true);
    expect(snap.tasks.map((t: { title: string }) => t.title)).toContain("Ship release");
    expect(snap.projects).toHaveLength(1);
    expect(snap.habits).toHaveLength(1);
    expect(snap.goals[0].milestones).toHaveLength(1);
    const file = await backup.GET(new Request("http://localhost/api/backup", { headers: headers() }));
    expect(file.status).toBe(200);
    expect((await file.json()).data.tasks).toHaveLength(1);
  });

  it("cannot make any kind of change: each one is refused with 403 read_only and nothing is written", async () => {
    const before = await fingerprint(demoId);
    for (const change of everyKindOfChange()) {
      const res = await send([change]);
      expect(res.status, change.type).toBe(403);
      expect(await res.json(), change.type).toEqual({ error: expect.stringContaining("shared demo account"), code: "read_only" });
    }
    expect(await fingerprint(demoId)).toBe(before);
  });

  it("cannot run a bulk batch of changes", async () => {
    const before = await fingerprint(demoId);
    const res = await send(everyKindOfChange());
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("read_only");
    expect(await fingerprint(demoId)).toBe(before);
  });

  it("cannot import or restore a backup, in either mode, even its own", async () => {
    const before = await fingerprint(demoId);
    const own = await (await backup.GET(new Request("http://localhost/api/backup", { headers: headers() }))).json();
    own.data.tasks = [];
    for (const mode of ["merge", "replace"] as const) {
      const res = await restore(own, mode);
      expect(res.status, mode).toBe(403);
      expect((await res.json()).code, mode).toBe("read_only");
    }
    expect(await fingerprint(demoId)).toBe(before);
  });

  it("cannot change its profile, password, email, recovery key, or be deleted or recovered", async () => {
    const before = await fingerprint(demoId);
    expect((await send([{ type: "settings.update", name: "Hijacked" }])).status).toBe(403);
    for (const [action, body] of [
      ["change-password", { currentPassword: PASSWORD, newPassword: "hijacked-123" }],
      ["change-email", { password: PASSWORD, email: `${randomUUID()}@example.test` }],
      ["new-recovery-key", { password: PASSWORD }],
      ["delete-account", { password: PASSWORD }],
    ] as const) {
      const res = await authReq(action, body);
      expect(res.status, action).toBe(403);
      expect((await res.json()).code, action).toBe("read_only");
    }
    jar.clear();
    const recover = await authReq("recover", { email: DEMO_EMAIL, recoveryKey: "AAAA-BBBB-CCCC-DDDD", password: "hijacked-123" });
    expect(recover.status).toBe(403);
    expect(await fingerprint(demoId)).toBe(before);
  });

  it("cannot get around the rule with headers, query parameters or claims in the body", async () => {
    const before = await fingerprint(demoId);
    const change = [{ type: "task.update", id: ids.task, patch: { title: "bypass" }, at: at() }];
    const attempts = [
      send(change, { "x-read-only": "false", "x-demo": "0", "x-taskflow-user": "someone-else" }),
      send(change, {}, "http://localhost/api/commands?readOnly=false&demo=0"),
      send(change, {}, "http://localhost/api/commands", { commands: change, readOnly: false, user: { email: normalEmail, readOnly: false } }),
      send([{ type: "settings.update", settings: { readOnly: false } }]),
    ];
    for (const res of await Promise.all(attempts)) expect(res.status).toBe(403);
    expect(await fingerprint(demoId)).toBe(before);
    // The flag only ever comes from the server.
    expect((await read()).user.readOnly).toBe(true);
  });

  it("an offline queue replayed later, however large, changes nothing", async () => {
    const before = await fingerprint(demoId);
    // What a browser would send on reconnecting: its whole queue, in batches of up to 100.
    const queue = Array.from({ length: 100 }, (_, i) => ({ type: "task.create", data: { id: randomUUID(), title: `queued ${i}`, createdAt: at() } }));
    const res = await send(queue);
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("read_only");
    expect(await fingerprint(demoId)).toBe(before);
  });
});

describe("everyone else", () => {
  it("requests without a session are still refused with 401", async () => {
    jar.clear();
    expect((await send([{ type: "task.create", data: { id: randomUUID(), title: "x", createdAt: at() } }])).status).toBe(401);
    expect((await restore({}, "merge")).status).toBe(401);
    expect((await data.GET(new Request("http://localhost/api/data", { headers: headers() }))).status).toBe(401);
  });

  it("ordinary accounts keep every write permission, and are not flagged read-only", async () => {
    await signIn(normalEmail);
    const snap = await read();
    expect(snap.user.readOnly).toBeUndefined();
    const projectId = randomUUID(), taskId = randomUUID(), habitId = randomUUID(), goalId = randomUUID();
    const res = await send([
      { type: "project.create", data: { id: projectId, name: "Mine", createdAt: at() } },
      { type: "task.create", data: { id: taskId, title: "Mine", createdAt: at(), projectId } },
      { type: "task.update", id: taskId, patch: { title: "Mine, edited" }, at: at() },
      { type: "habit.create", data: { id: habitId, name: "Mine", createdAt: at() } },
      { type: "habit.log", habitId, date: "2026-01-01", done: true },
      { type: "goal.create", data: { id: goalId, title: "Mine", createdAt: at() } },
      { type: "settings.update", name: "Normal, renamed" },
      { type: "goal.delete", id: goalId },
    ]);
    expect(res.status).toBe(200);
    expect((await res.json()).results.every((r: { ok: boolean }) => r.ok)).toBe(true);

    const file = await (await backup.GET(new Request("http://localhost/api/backup", { headers: headers() }))).json();
    const merged = await restore(file, "merge");
    expect(merged.status).toBe(200);
    const replaced = await restore(file, "replace");
    expect(replaced.status).toBe(200);
    const after = await read();
    expect(after.user.name).toBe("Normal, renamed");
    expect(after.tasks.map((t: { title: string }) => t.title)).toContain("Mine, edited");
  });

  it("one account's restriction never affects another, in either order", async () => {
    await signIn(DEMO_EMAIL);
    const demoBefore = await fingerprint(demoId);
    expect((await send([{ type: "task.create", data: { id: randomUUID(), title: "demo", createdAt: at() } }])).status).toBe(403);
    await signIn(normalEmail);
    const ok = await send([{ type: "task.create", data: { id: randomUUID(), title: "after the demo was refused", createdAt: at() } }]);
    expect(ok.status).toBe(200);
    await signIn(DEMO_EMAIL);
    expect((await send([{ type: "task.create", data: { id: randomUUID(), title: "demo again", createdAt: at() } }])).status).toBe(403);
    expect(await fingerprint(demoId)).toBe(demoBefore);
  });

  it("nobody can register at, or move an account to, the reserved demo domain", async () => {
    jar.clear();
    const reg = await authReq("register", { name: "Poser", email: "someone@demo.taskflow.test", password: PASSWORD });
    expect(reg.status).toBe(400);
    await signIn(normalEmail);
    const move = await authReq("change-email", { password: PASSWORD, email: "aisha@demo.taskflow.test" });
    expect(move.status).toBe(400);
    expect((await read()).user.email).toBe(normalEmail);
  });
});
