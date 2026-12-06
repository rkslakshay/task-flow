import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { eq, lt } from "drizzle-orm";
import { cookies } from "next/headers";
import { getDb, schema, type DB } from "@/db";
import { clearLimit, countHit, underLimit } from "./rate-limit";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: { N: number; r: number; p: number; maxmem: number }) => Promise<Buffer>;

const N = 2 ** 15;
const R = 8;
const P = 1;
const MAXMEM = 128 * N * R * 2;

export const SESSION_COOKIE = "tf_session";
export const SESSION_DAYS = 30;

/** scrypt with a random salt; parameters are stored so they can be raised later. */
export async function hashSecret(secret: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(secret.normalize("NFKC"), salt, 32, { N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export async function verifySecret(secret: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, saltB64, hashB64] = stored.split("$");
  if (alg !== "scrypt" || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64url");
  const actual = await scrypt(secret.normalize("NFKC"), Buffer.from(saltB64, "base64url"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: MAXMEM,
  });
  return timingSafeEqual(actual, expected);
}

/** A dummy verification keeps response timing the same when an email is unknown. */
let dummyHash: Promise<string> | null = null;
export async function burnVerify(secret: string) {
  dummyHash ??= hashSecret("taskflow-timing-equaliser");
  await verifySecret(secret, await dummyHash);
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function newRecoveryKey() {
  // 16 characters (about 80 bits), grouped so it can be written down.
  const raw = randomBytes(13).toString("base64url").replace(/[-_]/g, "x").toUpperCase().slice(0, 16);
  return raw.match(/.{4}/g)!.join("-");
}

export async function createSession(db: DB, userId: string, userAgent: string | null) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000);
  await db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, new Date().toISOString()));
  await db.insert(schema.sessions).values({ id: hashToken(token), userId, expiresAt: expiresAt.toISOString(), userAgent: userAgent?.slice(0, 200) ?? null });
  return { token, expiresAt };
}

export async function setSessionCookie(token: string, expires: Date, secure: boolean) {
  const store = await cookies();
  store.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure, path: "/", expires });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export const isSecureRequest = (req: Request) =>
  req.headers.get("x-forwarded-proto") === "https" || new URL(req.url).protocol === "https:";

export type SessionUser = typeof schema.users.$inferSelect;

/** Resolves the signed-in user from the session cookie, extending sessions in their second half. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const id = hashToken(token);
  const rows = await db
    .select({ user: schema.users, expiresAt: schema.sessions.expiresAt })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.sessions.userId, schema.users.id))
    .where(eq(schema.sessions.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const expires = Date.parse(row.expiresAt);
  if (expires < Date.now()) {
    await db.delete(schema.sessions).where(eq(schema.sessions.id, id));
    return null;
  }
  if (expires - Date.now() < (SESSION_DAYS / 2) * 86400000) {
    await db.update(schema.sessions).set({ expiresAt: new Date(Date.now() + SESSION_DAYS * 86400000).toISOString() }).where(eq(schema.sessions.id, id));
  }
  return row.user;
}

export async function deleteCurrentSession() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return;
  const db = await getDb();
  await db.delete(schema.sessions).where(eq(schema.sessions.id, hashToken(token)));
}

/** Per-account failure throttle (10 per 15 minutes), on the atomic database counters in rate-limit.ts. */
const throttle = (key: string) => ({ key, max: 10, windowMs: 15 * 60 * 1000 });
export const checkThrottle = (db: DB, key: string) => underLimit(db, throttle(key));
export const recordFailure = (db: DB, key: string) => countHit(db, throttle(key));
export const clearThrottle = (db: DB, key: string) => clearLimit(db, key);
