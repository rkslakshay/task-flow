// Read-only: lists what the disposable database contains. Never writes.
import { createClient } from "@libsql/client/web";
import { isTestEmail, loadDisposableTarget } from "./guard";
const t = loadDisposableTarget();
console.log(`Target: Turso ${t.host} (token configured, not shown)`);
const c = createClient({ url: t.url, authToken: t.token });
const started = Date.now();
const tables = (await c.execute("SELECT name, type FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_litestream%' ORDER BY type, name")).rows;
console.log(`round trip: ${Date.now() - started} ms`);
console.log(`objects: ${tables.length}`, tables.map((r) => `${r.type}:${r.name}`).join(", ") || "(none)");
if (tables.some((r) => r.name === "users")) {
  const users = (await c.execute("SELECT email FROM users")).rows.map((r) => String(r.email));
  const foreign = users.filter((e) => !isTestEmail(e));
  console.log(`users: ${users.length}; not created by tests: ${foreign.length}`);
}
console.log("foreign_keys pragma on this connection:", (await c.execute("PRAGMA foreign_keys")).rows[0]);
c.close();
