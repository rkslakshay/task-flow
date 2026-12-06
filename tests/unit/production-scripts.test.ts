import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { afterAll, describe, expect, it } from "vitest";

/** The maintenance scripts, run as they would be from a terminal, against throwaway databases. */
const root = process.cwd();
const dir = mkdtempSync(path.join(tmpdir(), "taskflow-scripts-"));
const fileUrl = (name: string) => `file:${path.join(dir, name).replace(/\\/g, "/")}`;
afterAll(() => {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    /* Windows may hold a file briefly; the OS cleans its temp folder. */
  }
});

function script(name: string, args: string[], env: Record<string, string>, cwd = root) {
  const res = spawnSync("npx", ["tsx", path.join(root, "scripts", name), ...args], {
    cwd,
    env: { ...process.env, DATABASE_AUTH_TOKEN: "", ...env },
    encoding: "utf8",
    shell: true,
    timeout: 240000,
  });
  return { code: res.status, out: `${res.stdout}\n${res.stderr}` };
}
const query = async (url: string, sql: string) => {
  const c = createClient({ url });
  try {
    return (await c.execute(sql)).rows;
  } finally {
    c.close();
  }
};

describe("db:migrate", () => {
  it("migrates a fresh database, then does nothing on a second run", () => {
    const url = fileUrl("fresh.db");
    const first = script("migrate.mts", [], { DATABASE_URL: url });
    expect(first.code, first.out).toBe(0);
    expect(first.out).toMatch(/Target: local database/);
    expect(first.out).toMatch(/Applied 2 migration\(s\)/);
    const again = script("migrate.mts", [], { DATABASE_URL: url });
    expect(again.code, again.out).toBe(0);
    expect(again.out).toMatch(/Already up to date \(2 migrations\)/);
  });

  it("refuses a remote database without explicit confirmation, and --remote for a local file", () => {
    const remote = script("migrate.mts", [], { DATABASE_URL: "libsql://prod-db.turso.io" });
    expect(remote.code).toBe(1);
    expect(remote.out).toMatch(/--remote --confirm-host=prod-db\.turso\.io/);
    const wrongHost = script("migrate.mts", ["--remote", "--confirm-host=other.turso.io"], { DATABASE_URL: "libsql://prod-db.turso.io", DATABASE_AUTH_TOKEN: "t" });
    expect(wrongHost.code).toBe(1);
    const local = script("migrate.mts", ["--remote"], { DATABASE_URL: fileUrl("local.db") });
    expect(local.code).toBe(1);
    expect(local.out).toMatch(/local file/);
    expect(existsSync(path.join(dir, "local.db"))).toBe(false);
  });

  it("rolls a failed migration back completely", async () => {
    const url = fileUrl("conflict.db");
    // A table the first migration also creates, so its batch fails part-way.
    await query(url, "CREATE TABLE users (id text PRIMARY KEY)");
    const res = script("migrate.mts", [], { DATABASE_URL: url });
    expect(res.code).toBe(1);
    expect(res.out).toMatch(/rolled back/);
    const tables = (await query(url, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")).map((r) => String(r.name)).sort();
    expect(tables).toEqual(["__drizzle_migrations", "users"]);
    expect(await query(url, "SELECT * FROM __drizzle_migrations")).toHaveLength(0);
  });
});

describe("db:seed", () => {
  it("refuses a remote database unless told explicitly, without touching it", () => {
    const res = script("seed.mts", [], { DATABASE_URL: "libsql://prod-db.turso.io" });
    expect(res.code).toBe(1);
    expect(res.out).toMatch(/--remote --confirm-host=prod-db\.turso\.io/);
    const noToken = script("seed.mts", ["--remote", "--confirm-host=prod-db.turso.io"], { DATABASE_URL: "libsql://prod-db.turso.io" });
    expect(noToken.code).toBe(1);
    expect(noToken.out).toMatch(/DATABASE_AUTH_TOKEN is not set/);
  });

  it("is repeatable, creates exactly five demo accounts, and leaves ordinary accounts alone", async () => {
    const url = fileUrl("seed.db");
    expect(script("migrate.mts", [], { DATABASE_URL: url }).code).toBe(0);
    await query(url, "INSERT INTO users (id, email, name, password_hash, recovery_hash, settings) VALUES ('keep-me', 'friend@example.test', 'Friend', 'x', 'x', '{}')");
    await query(url, "INSERT INTO projects (id, user_id, name, color, icon, created_at) VALUES ('friend-project', 'keep-me', 'Mine', '#000000', 'folder', '2026-01-01T00:00:00.000Z')");

    const first = script("seed.mts", [], { DATABASE_URL: url });
    expect(first.code, first.out).toBe(0);
    const counts = async () => (await query(url, "SELECT (SELECT count(*) FROM users WHERE email LIKE '%@demo.taskflow.test') AS demo, (SELECT count(*) FROM tasks) AS tasks, (SELECT count(*) FROM habits) AS habits, (SELECT count(*) FROM checklist_items) AS checklist, (SELECT count(*) FROM habit_logs) AS logs"))[0];
    const afterFirst = await counts();
    expect(Number(afterFirst.demo)).toBe(5);

    const second = script("seed.mts", [], { DATABASE_URL: url });
    expect(second.code, second.out).toBe(0);
    expect(second.out).toMatch(/Removed 5 existing demo account\(s\)/);
    expect(await counts()).toEqual(afterFirst); // same totals: nothing duplicated, nothing left over

    expect(await query(url, "SELECT id FROM users WHERE email = 'friend@example.test'")).toHaveLength(1);
    expect(await query(url, "SELECT id FROM projects WHERE id = 'friend-project'")).toHaveLength(1);
    expect(await query(url, "SELECT count(*) AS n FROM tasks WHERE user_id NOT IN (SELECT id FROM users)")).toEqual([{ n: 0 }]);
  }, 300000);
});

describe("db:backup", () => {
  it("still copies a local database into backups/", async () => {
    const url = fileUrl("tobackup.db");
    expect(script("migrate.mts", [], { DATABASE_URL: url }).code).toBe(0);
    const work = mkdtempSync(path.join(dir, "cwd-"));
    const res = script("backup.mts", [], { DATABASE_URL: url }, work);
    expect(res.code, res.out).toBe(0);
    const files = readdirSync(path.join(work, "backups"));
    expect(files).toHaveLength(1);
    expect(await query(`file:${path.join(work, "backups", files[0]).replace(/\\/g, "/")}`, "SELECT count(*) AS n FROM __drizzle_migrations")).toEqual([{ n: 2 }]);
    // Two cold `npx tsx` starts: about 3 s normally, but once 27.6 s on a loaded machine (Phase
    // 3.8.2). spawnSync blocks the event loop, so the default 20 s test timeout could never stop a
    // hung script; it only failed this test after both scripts had already succeeded. Each spawn
    // keeps its own 240 s limit (script() above), which is the real guard against a hang.
  }, 120000);

  it("refuses a remote database", () => {
    const res = script("backup.mts", [], { DATABASE_URL: "libsql://prod-db.turso.io" });
    expect(res.code).toBe(1);
    expect(res.out).toMatch(/local SQLite file/);
  });
});
