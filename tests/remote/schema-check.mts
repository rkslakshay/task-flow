// Read-only: compares the remote schema with a local database migrated from the same files.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient as localClient } from "@libsql/client";
import { createClient as remoteClient } from "@libsql/client/web";
import { createDb, runMigrations } from "../../src/db";
import { loadDisposableTarget } from "./guard";

const t = loadDisposableTarget();
const remote = remoteClient({ url: t.url, authToken: t.token });
const localUrl = "file:" + pathToFileURL(path.join(mkdtempSync(path.join(tmpdir(), "schema-ref-")), "ref.db")).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const ref = await createDb(localUrl);
await runMigrations(ref);
ref.client.close();
const local = localClient({ url: localUrl });

type Exec = { execute: (s: string) => Promise<{ rows: Record<string, unknown>[] }> };
async function describeSchema(c: Exec) {
  const objs = (await c.execute("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_litestream%' ORDER BY type, name")).rows;
  const fks: string[] = [];
  for (const o of objs.filter((x) => x.type === "table")) {
    for (const fk of (await c.execute(`SELECT * FROM pragma_foreign_key_list('${o.name}')`)).rows) fks.push(`${o.name}.${fk.from}->${fk.table}.${fk.to} ${fk.on_delete}`);
  }
  return { objects: objs.map((o) => `${o.type}:${o.name}:${String(o.sql ?? "").replace(/\s+/g, " ")}`), fks: fks.sort() };
}

const r = await describeSchema(remote);
const l = await describeSchema(local);
const count = (s: { objects: string[]; fks: string[] }) => `${s.objects.filter((o) => o.startsWith("table")).length} tables, ${s.objects.filter((o) => o.startsWith("index")).length} indexes, ${s.fks.length} foreign keys`;
console.log("remote:", count(r));
console.log("local reference:", count(l));
const onlyRemote = r.objects.filter((x) => !l.objects.includes(x));
const onlyLocal = l.objects.filter((x) => !r.objects.includes(x));
console.log("schema identical:", onlyRemote.length === 0 && onlyLocal.length === 0 && JSON.stringify(r.fks) === JSON.stringify(l.fks), onlyRemote.slice(0, 3), onlyLocal.slice(0, 3));
const mig = (await remote.execute("SELECT hash, created_at FROM __drizzle_migrations ORDER BY created_at")).rows;
const refMig = (await local.execute("SELECT hash, created_at FROM __drizzle_migrations ORDER BY created_at")).rows;
const norm = (rows: Record<string, unknown>[]) => JSON.stringify(rows.map((x) => [x.hash, String(x.created_at)]));
console.log("migration records:", mig.length, "| same hashes and timestamps as local:", norm(mig) === norm(refMig));
console.log("integrity_check:", (await remote.execute("PRAGMA integrity_check")).rows[0].integrity_check);
local.close();
remote.close();
