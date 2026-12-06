// Proves migration batch semantics on the disposable Turso database with throwaway "probe"
// migrations and their own tracking table. Removes everything it created at the end.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client/web";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { loadDisposableTarget } from "./guard";

const t = loadDisposableTarget();
const PROBE_TABLE = "__probe_migrations";
const open = () => createClient({ url: t.url, authToken: t.token });

function folder(migrations: { tag: string; sql: string[] }[]) {
  const dir = mkdtempSync(path.join(tmpdir(), "probe-mig-"));
  mkdirSync(path.join(dir, "meta"));
  const now = Date.now();
  writeFileSync(path.join(dir, "meta", "_journal.json"), JSON.stringify({ version: "7", dialect: "sqlite", entries: migrations.map((m, i) => ({ idx: i, version: "6", when: now + i, tag: m.tag, breakpoints: true })) }));
  for (const m of migrations) writeFileSync(path.join(dir, `${m.tag}.sql`), m.sql.join("\n--> statement-breakpoint\n"));
  return dir;
}
const objects = async () => (await open().execute("SELECT name FROM sqlite_master WHERE name LIKE 'probe_%' OR name = '__probe_migrations' ORDER BY name")).rows.map((r) => String(r.name));
const recorded = async () => {
  try {
    return Number((await open().execute(`SELECT count(*) AS n FROM ${PROBE_TABLE}`)).rows[0].n);
  } catch {
    return 0;
  }
};

// 1. A pending batch whose last statement fails: nothing of it may remain.
const bad = folder([
  { tag: "0000_probe_ok", sql: ["CREATE TABLE probe_a (id text PRIMARY KEY)", "CREATE INDEX probe_a_idx ON probe_a (id)", "INSERT INTO probe_a (id) VALUES ('row')"] },
  { tag: "0001_probe_bad", sql: ["CREATE TABLE probe_b (id text)", "CREATE TABLE probe_a (id text)"] },
]);
let failed = "";
try {
  await migrate(drizzle(open()), { migrationsFolder: bad, migrationsTable: PROBE_TABLE });
} catch (err) {
  failed = String((err as Error).message).slice(0, 90);
}
console.log("1. failing batch:", failed ? `rejected (${failed})` : "UNEXPECTEDLY SUCCEEDED");
console.log("   objects left:", (await objects()).join(", ") || "(none)", "| recorded migrations:", await recorded());

// 2. Two clients apply the same valid batch at the same moment.
const good = folder([{ tag: "0000_probe_race", sql: ["CREATE TABLE probe_r (id text PRIMARY KEY, v integer)", "CREATE INDEX probe_r_idx ON probe_r (v)"] }]);
const race = await Promise.allSettled([1, 2].map(() => migrate(drizzle(open()), { migrationsFolder: good, migrationsTable: PROBE_TABLE })));
console.log("2. concurrent apply:", race.map((r) => (r.status === "fulfilled" ? "ok" : `failed: ${String((r.reason as Error).message).slice(0, 70)}`)).join(" | "));
console.log("   objects:", (await objects()).join(", "), "| recorded migrations:", await recorded());
const again = await migrate(drizzle(open()), { migrationsFolder: good, migrationsTable: PROBE_TABLE }).then(() => "ok", (e) => `failed: ${e.message}`);
console.log("   re-run after race:", again, "| recorded:", await recorded());

// Clean up: drop only the probe objects this script created.
const c = open();
for (const name of ["probe_r", "probe_a", "probe_b", PROBE_TABLE]) await c.execute(`DROP TABLE IF EXISTS ${name}`);
console.log("cleanup: objects left:", (await objects()).join(", ") || "(none)");
for (const d of [bad, good]) rmSync(d, { recursive: true, force: true });
