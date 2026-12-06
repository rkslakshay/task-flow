import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { schema, withDbRetry, type DB } from "@/db";

/**
 * Fixed-window counters kept in the database (table login_attempts), so every serverless
 * instance sees the same numbers and nothing depends on process memory. Each update is one
 * atomic statement, so concurrent requests cannot lose counts.
 */
export type Limit = { key: string; max: number; windowMs: number };

/** True while the key is still under its limit for the current window. */
export async function underLimit(db: DB, { key, max, windowMs }: Limit): Promise<boolean> {
  const [row] = await db.select().from(schema.loginAttempts).where(eq(schema.loginAttempts.key, key)).limit(1);
  if (!row) return true;
  if (Date.now() - Date.parse(row.windowStart) > windowMs) return true;
  return row.count < max;
}

/**
 * Counts one event against the key, starting a fresh window if the old one has expired, and
 * returns the new count. One atomic statement: concurrent callers each get a distinct count.
 */
export async function countHit(db: DB, { key, windowMs }: Pick<Limit, "key" | "windowMs">): Promise<number> {
  const now = new Date().toISOString();
  const cutoff = new Date(Date.now() - windowMs).toISOString();
  const [row] = await db
    .insert(schema.loginAttempts)
    .values({ key, count: 1, windowStart: now })
    .onConflictDoUpdate({
      target: schema.loginAttempts.key,
      set: {
        count: sql`CASE WHEN ${schema.loginAttempts.windowStart} < ${cutoff} THEN 1 ELSE ${schema.loginAttempts.count} + 1 END`,
        windowStart: sql`CASE WHEN ${schema.loginAttempts.windowStart} < ${cutoff} THEN ${now} ELSE ${schema.loginAttempts.windowStart} END`,
      },
    })
    .returning({ count: schema.loginAttempts.count });
  return row.count;
}

/**
 * Claims one attempt BEFORE the work it guards, and says whether it is within the limit.
 *
 * Checking first and counting afterwards lets a burst of simultaneous requests all pass the
 * check before any of them is counted (seen against Turso: 25 parallel guesses, none refused).
 * Claiming first closes that gap: the (max+1)-th claim is refused however the requests overlap.
 * Call `release` when the attempt turns out fine, so only failures use up the allowance.
 */
export async function claim(db: DB, limit: Limit): Promise<boolean> {
  // A single statement: if the database was busy it did not apply, so trying again is safe.
  return (await withDbRetry(() => countHit(db, limit))) <= limit.max;
}

/** Gives back a claimed attempt (e.g. the sign-in succeeded). Never goes below zero. */
export async function release(db: DB, key: string): Promise<void> {
  await withDbRetry(() =>
    db
      .update(schema.loginAttempts)
      .set({ count: sql`MAX(${schema.loginAttempts.count} - 1, 0)` })
      .where(eq(schema.loginAttempts.key, key)),
  );
}

export const clearLimit = (db: DB, key: string) => db.delete(schema.loginAttempts).where(eq(schema.loginAttempts.key, key));

/**
 * The client's address as reported by the hosting platform (Vercel sets x-forwarded-for).
 * Stored only as a short one-way hash, never as the address itself.
 */
export function clientKey(req: Request): string {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip")?.trim() || "unknown";
  return createHash("sha256").update(`taskflow:${ip}`).digest("hex").slice(0, 32);
}

const MIN = 60 * 1000;

/** Failed sign-ins or recoveries for one account. */
export const accountLimit = (action: "login" | "recover", email: string): Limit => ({ key: `${action}:${email}`, max: 10, windowMs: 15 * MIN });
/** Failed sign-ins or recoveries from one address, across all accounts. */
export const addressLimit = (action: "login" | "recover", req: Request): Limit => ({ key: `ip:${action}:${clientKey(req)}`, max: 20, windowMs: 15 * MIN });
/** Account-creation attempts (successful or not) from one address. */
export const registerLimit = (req: Request): Limit => ({ key: `ip:register:${clientKey(req)}`, max: 10, windowMs: 60 * MIN });
