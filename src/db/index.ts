import type { Client } from "@libsql/client";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { mkdirSync } from "node:fs";
import path from "node:path";
import * as schema from "./schema";

export type DB = LibSQLDatabase<typeof schema>;

export type Holder = { client: Client; db: DB; url: string; ready?: Promise<void> };
const globalForDb = globalThis as unknown as { __taskflowDb?: Promise<Holder> };

type Env = Record<string, string | undefined>;

/** The local SQLite file used when nothing else is configured (local development only). */
export const LOCAL_DATABASE_URL = "file:./data/taskflow.db";

/**
 * True when this process serves a hosted deployment, where the database must be remote:
 *
 * - on Vercel (VERCEL set), except `vercel dev` and pulled development settings
 *   (VERCEL_ENV=development), which run on this computer;
 * - anywhere TASKFLOW_HOSTED is 1, true or on (other hosts).
 *
 * Local development, `npm start`, the tests and the maintenance scripts set neither.
 */
export function isHostedRuntime(env: Env = process.env): boolean {
  const flag = env.TASKFLOW_HOSTED?.trim().toLowerCase();
  if (flag === "1" || flag === "true" || flag === "on") return true;
  return !!env.VERCEL?.trim() && env.VERCEL_ENV?.trim().toLowerCase() !== "development";
}

/** Refused configuration: a hosted copy never falls back to, or runs on, a local SQLite file. */
export class DatabaseConfigError extends Error {
  constructor(problem: string) {
    super(`TaskFlow is running as a hosted deployment, but ${problem} Set DATABASE_URL to the hosted database (libsql://, https:// or wss://) and DATABASE_AUTH_TOKEN to its token. A hosted copy never falls back to a local SQLite file.`);
    this.name = "DatabaseConfigError";
  }
}

const HOSTED_PROTOCOLS = new Set(["libsql:", "https:", "wss:"]);

/**
 * Why `url` is not acceptable for a hosted deployment, or null when it is. The message never
 * repeats any part of the value, so neither a host nor a credential can reach a log or a page.
 */
export function hostedDatabaseProblem(url: string | undefined): string | null {
  const value = url?.trim();
  if (!value) return "DATABASE_URL is not set.";
  if (isLocalDatabase(value)) return "DATABASE_URL points to a local SQLite file, which a hosted deployment cannot keep.";
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return "DATABASE_URL is not a valid database URL.";
  }
  if (!HOSTED_PROTOCOLS.has(parsed.protocol)) return "DATABASE_URL does not use an encrypted remote database connection.";
  if (!parsed.hostname) return "DATABASE_URL has no host.";
  if (parsed.searchParams.get("tls") === "0") return "DATABASE_URL turns encryption off (tls=0).";
  return null;
}

/**
 * The database to use. Locally: DATABASE_URL, or the local SQLite file when it is unset. Hosted
 * (see isHostedRuntime): DATABASE_URL must be a valid remote database, or this throws
 * DatabaseConfigError, so a hosted copy fails closed instead of quietly storing data on a
 * server's temporary disk.
 */
export function databaseUrl(env: Env = process.env): string {
  const configured = env.DATABASE_URL?.trim();
  if (isHostedRuntime(env)) {
    const problem = hostedDatabaseProblem(configured);
    if (problem) throw new DatabaseConfigError(problem);
    return configured!;
  }
  return configured || LOCAL_DATABASE_URL;
}

/** A SQLite file on this computer (or in memory), as opposed to a database reached over the network. */
export const isLocalDatabase = (url: string) => url.startsWith("file:") || url === ":memory:";

/** Host name of a remote database, for showing which database a command will touch. Never includes credentials. */
export function databaseTarget(url: string): string {
  if (isLocalDatabase(url)) return url.slice(5) || url;
  try {
    return new URL(url).host;
  } catch {
    return "(unparseable DATABASE_URL)";
  }
}

/**
 * Opens a database. Local files use the native libSQL driver; remote databases (Turso) use the
 * HTTP-only build of the same client, so a serverless function never loads the native module.
 * Drizzle's matching entry point is imported too: plain "drizzle-orm/libsql" would import the
 * native client itself (verified against Turso in Phase 3, tests/remote/native-probe.mts).
 */
export async function createDb(url: string, authToken?: string): Promise<Holder> {
  if (isLocalDatabase(url)) {
    if (url.startsWith("file:")) mkdirSync(path.dirname(path.resolve(url.slice(5))), { recursive: true });
    const [{ createClient }, { drizzle }] = await Promise.all([import("@libsql/client"), import("drizzle-orm/libsql/node")]);
    const client = createClient({ url });
    return { client, db: drizzle(client, { schema }), url };
  }
  const [{ createClient }, { drizzle }] = await Promise.all([import("@libsql/client/web"), import("drizzle-orm/libsql/web")]);
  const client: Client = createClient({ url, authToken });
  return { client, db: drizzle(client, { schema }) as unknown as DB, url };
}

/** Applies pending migrations in one atomic batch. Safe to repeat: applied ones are skipped. */
export async function runMigrations(holder: Holder) {
  if (holder.url.startsWith("file:")) {
    // WAL gives concurrent readers and survives crashes; persisted in the file itself.
    await holder.client.execute("PRAGMA journal_mode=WAL");
  }
  await migrate(holder.db, { migrationsFolder: path.resolve(process.cwd(), "drizzle") });
}

/**
 * Local databases are migrated automatically on first use, as before. A remote production
 * database never is: migrations there are a deliberate step (`npm run db:migrate -- --remote`),
 * so no serverless instance ever races another to change the schema.
 */
export const shouldAutoMigrate = (url: string) => isLocalDatabase(url);

function holder(): Promise<Holder> {
  globalForDb.__taskflowDb ??= (async () => {
    const url = databaseUrl();
    // Said once per server process, so a wrong target is never silent. Host or file path only.
    console.info(`[taskflow] database: ${isLocalDatabase(url) ? "local SQLite" : "remote"} ${databaseTarget(url)}`);
    const h = await createDb(url, process.env.DATABASE_AUTH_TOKEN);
    if (shouldAutoMigrate(url)) await runMigrations(h);
    return h;
  })().catch((err) => {
    // A failed start (say, the database was unreachable) must not stick: the next request retries.
    globalForDb.__taskflowDb = undefined;
    throw err;
  });
  return globalForDb.__taskflowDb;
}

/** Returns the database, applying pending migrations on first use when it is a local file. */
export async function getDb(): Promise<DB> {
  return (await holder()).db;
}

// ---------------------------------------------------------------------------------------------
// Transient write conflicts

/** The database was briefly busy and nothing was written; the same operation can be tried again. */
export class TransientDbError extends Error {
  constructor(cause: unknown) {
    super("The database is busy. Please try again.");
    this.cause = cause;
  }
}

/**
 * True only for errors that mean "nothing was written, try again later": SQLite's BUSY and
 * LOCKED codes, and the libSQL client's TRANSACTION_ACTIVE (all of its connections are held by
 * other open transactions, so this one never began). Validation, ownership and constraint
 * errors are permanent and are never retried.
 */
export function isTransientDbError(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e && depth < 5; e = (e as { cause?: unknown }).cause, depth++) {
    const code = String((e as { code?: unknown }).code ?? "");
    const message = String((e as { message?: unknown }).message ?? "");
    if (/^SQLITE_(BUSY|LOCKED)|^TRANSACTION_ACTIVE$/.test(code) || /SQLITE_BUSY|SQLITE_LOCKED|database is locked|database table is locked/i.test(message)) return true;
  }
  return false;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs `fn` again when it fails with a transient lock, with exponential backoff and jitter, at
 * most `attempts` times in total. `fn` must be a whole transaction, so a failed attempt has left
 * nothing behind and repeating it cannot apply anything twice. Gives up with TransientDbError.
 */
export async function withDbRetry<T>(fn: () => Promise<T>, { attempts = 6, baseMs = 25, maxMs = 800 } = {}): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (!isTransientDbError(err)) throw err;
      if (attempt >= attempts) throw new TransientDbError(err);
      const ceiling = Math.min(maxMs, baseMs * 2 ** (attempt - 1));
      await sleep(ceiling / 2 + Math.random() * (ceiling / 2));
    }
  }
}

export { schema };
