import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { mkdirSync } from "node:fs";
import path from "node:path";
import * as schema from "./schema";

export type DB = LibSQLDatabase<typeof schema>;

type Holder = { client: Client; db: DB; ready?: Promise<void> };
const globalForDb = globalThis as unknown as { __taskflowDb?: Holder };

export function databaseUrl(): string {
  return process.env.DATABASE_URL || "file:./data/taskflow.db";
}

export function createDb(url: string, authToken?: string): Holder {
  if (url.startsWith("file:")) {
    mkdirSync(path.dirname(path.resolve(url.slice(5))), { recursive: true });
  }
  const client = createClient({ url, authToken });
  return { client, db: drizzle(client, { schema }) };
}

export async function runMigrations(holder: Holder) {
  if (databaseUrl().startsWith("file:")) {
    // WAL gives concurrent readers and survives crashes; persisted in the file itself.
    await holder.client.execute("PRAGMA journal_mode=WAL");
  }
  await migrate(holder.db, { migrationsFolder: path.resolve(process.cwd(), "drizzle") });
}

function holder(): Holder {
  if (!globalForDb.__taskflowDb) {
    globalForDb.__taskflowDb = createDb(databaseUrl(), process.env.DATABASE_AUTH_TOKEN);
  }
  return globalForDb.__taskflowDb;
}

/** Returns the database, applying pending migrations on first use. */
export async function getDb(): Promise<DB> {
  const h = holder();
  h.ready ??= runMigrations(h);
  await h.ready;
  return h.db;
}

export { schema };
