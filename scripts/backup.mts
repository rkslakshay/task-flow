import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { databaseUrl } from "../src/db";

const url = databaseUrl();
if (!url.startsWith("file:")) {
  console.error("db:backup copies a local SQLite file. For a remote database, use Settings > Download backup.");
  process.exit(1);
}
mkdirSync("backups", { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const target = path.join("backups", `taskflow-${stamp}.db`);
const client = createClient({ url });
// VACUUM INTO produces a consistent copy even while the app is running.
await client.execute({ sql: "VACUUM INTO ?", args: [target] });
client.close();
console.log(`Backup written to ${target} (${Math.round(statSync(target).size / 1024)} KB)`);
console.log(`To restore: stop the app and copy it over ${url.slice(5)} (delete any -wal and -shm files beside it).`);
