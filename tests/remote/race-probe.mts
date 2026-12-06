// Worst-case migration race: two clients send the same migration batch at the same instant,
// as two cold serverless instances could. Cleans up after itself.
import { createClient } from "@libsql/client/web";
import { loadDisposableTarget } from "./guard";
const t = loadDisposableTarget();
const open = () => createClient({ url: t.url, authToken: t.token });
const setup = open();
await setup.execute("CREATE TABLE IF NOT EXISTS __probe_race (hash text NOT NULL, created_at numeric)");
const batch = [
  { sql: "CREATE TABLE probe_x (id text PRIMARY KEY)", args: [] },
  { sql: "CREATE INDEX probe_x_idx ON probe_x (id)", args: [] },
  { sql: "INSERT INTO __probe_race (hash, created_at) VALUES ('h', 1)", args: [] },
];
const results = await Promise.allSettled([open().migrate(batch), open().migrate(batch)]);
console.log("simultaneous batches:", results.map((r) => (r.status === "fulfilled" ? "ok" : `failed: ${String((r.reason as Error).message).slice(0, 80)}`)).join(" | "));
console.log("tracking rows:", (await setup.execute("SELECT count(*) AS n FROM __probe_race")).rows[0].n, "| probe_x indexes:", (await setup.execute("SELECT count(*) AS n FROM sqlite_master WHERE name = 'probe_x_idx'")).rows[0].n);
console.log("integrity_check:", (await setup.execute("PRAGMA integrity_check")).rows[0]);
for (const n of ["probe_x", "__probe_race"]) await setup.execute(`DROP TABLE IF EXISTS ${n}`);
console.log("cleanup objects left:", (await setup.execute("SELECT count(*) AS n FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")).rows[0].n);
