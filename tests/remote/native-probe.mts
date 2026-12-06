// Run as a separate process: counts native addons loaded while the app opens a remote database.
const loaded: string[] = [];
const original = process.dlopen.bind(process);
process.dlopen = ((module: unknown, filename: string, ...rest: unknown[]) => {
  loaded.push(filename);
  return (original as (...a: unknown[]) => unknown)(module, filename, ...rest);
}) as typeof process.dlopen;

const { loadDisposableTarget } = await import("./guard");
const target = loadDisposableTarget();
const { createDb } = await import("../../src/db");
const holder = await createDb(target.url, target.token);
await holder.client.execute("SELECT 1");
holder.client.close();
console.log(`native modules loaded: ${loaded.length}${loaded.length ? ` (${loaded.map((f) => f.split(/[\\/]/).pop()).join(", ")})` : ""}`);

// For contrast, a local file database does load the native addon.
const before = loaded.length;
const { mkdtempSync } = await import("node:fs");
const { tmpdir } = await import("node:os");
const path = await import("node:path");
const local = await createDb("file:" + path.join(mkdtempSync(path.join(tmpdir(), "native-")), "x.db").split(path.sep).join("/"));
await local.client.execute("SELECT 1");
local.client.close();
console.log(`local file loaded ${loaded.length - before} native module(s)`);
