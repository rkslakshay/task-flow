import { randomUUID } from "node:crypto";
import { and, eq, ne, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, schema as s } from "@/db";
import { changeEmailSchema, changePasswordSchema, confirmPasswordSchema, loginSchema, recoverSchema, registerSchema } from "@/lib/auth-schemas";
import { assertSameOrigin, HttpError } from "@/lib/server/api";
import {
  burnVerify,
  checkThrottle,
  clearSessionCookie,
  clearThrottle,
  createSession,
  deleteCurrentSession,
  getSessionUser,
  hashSecret,
  hashToken,
  isSecureRequest,
  newRecoveryKey,
  recordFailure,
  setSessionCookie,
  verifySecret,
  SESSION_COOKIE,
} from "@/lib/server/auth";
import { DEFAULT_SETTINGS } from "@/lib/types";
import { isDemoEmail } from "@/lib/demo-accounts";
import { demoModeEnabled } from "@/lib/server/demo-mode";
import { isValidZone } from "@/lib/dates";
import { cookies } from "next/headers";
import { ZodError } from "zod";

async function signIn(req: Request, userId: string) {
  const db = await getDb();
  const { token, expiresAt } = await createSession(db, userId, req.headers.get("user-agent"));
  await setSessionCookie(token, expiresAt, isSecureRequest(req));
}

const THROTTLED = "Too many attempts. Please wait 15 minutes and try again.";

async function requireUser() {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Not signed in");
  return user;
}

type Handler = (req: Request, body: unknown) => Promise<Response>;

const handlers: Record<string, Handler> = {
  async register(_req, raw) {
    const body = registerSchema.parse(raw);
    const db = await getDb();
    const existing = (await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, body.email)).limit(1))[0];
    if (existing) throw new HttpError(409, "An account with this email already exists");
    const recoveryKey = newRecoveryKey();
    const id = randomUUID();
    const timezone = body.timezone && isValidZone(body.timezone) ? body.timezone : DEFAULT_SETTINGS.timezone;
    const created = await db
      .insert(s.users)
      .values({
        id,
        email: body.email,
        name: body.name,
        passwordHash: await hashSecret(body.password),
        recoveryHash: await hashSecret(recoveryKey),
        settings: { timezone },
      })
      .onConflictDoNothing()
      .returning({ id: s.users.id });
    // Two simultaneous sign-ups with one email: the check above can pass for both.
    if (!created.length) throw new HttpError(409, "An account with this email already exists");
    await signIn(_req, id);
    // Shown once and never stored in readable form: the only way back in without email.
    return NextResponse.json({ ok: true, recoveryKey }, { status: 201 });
  },

  async login(req, raw) {
    const body = loginSchema.parse(raw);
    const db = await getDb();
    const key = `login:${body.email}`;
    if (!(await checkThrottle(db, key))) throw new HttpError(429, THROTTLED);
    const user = (await db.select().from(s.users).where(eq(s.users.email, body.email)).limit(1))[0];
    const ok = user ? await verifySecret(body.password, user.passwordHash) : (await burnVerify(body.password), false);
    if (!user || !ok) {
      await recordFailure(db, key);
      throw new HttpError(401, "Incorrect email or password");
    }
    await clearThrottle(db, key);
    await signIn(req, user.id);
    return NextResponse.json({ ok: true });
  },

  /** Local demo mode only: signs in to one of the seeded demo accounts, and nothing else. */
  async demo(req, raw) {
    if (!demoModeEnabled(req.headers.get("host"))) throw new HttpError(404, "Not found");
    const email = typeof (raw as { email?: unknown })?.email === "string" ? (raw as { email: string }).email.trim().toLowerCase() : "";
    if (!isDemoEmail(email)) throw new HttpError(400, "That is not a demo account");
    const db = await getDb();
    const user = (await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, email)).limit(1))[0];
    if (!user) throw new HttpError(404, "The demo accounts have not been created. Run npm run db:seed.");
    // Replaces any current session, so two accounts are never signed in at once in this browser.
    await deleteCurrentSession();
    await signIn(req, user.id);
    return NextResponse.json({ ok: true });
  },

  async logout() {
    await deleteCurrentSession();
    await clearSessionCookie();
    return NextResponse.json({ ok: true });
  },

  async recover(req, raw) {
    const body = recoverSchema.parse(raw);
    const db = await getDb();
    const key = `recover:${body.email}`;
    if (!(await checkThrottle(db, key))) throw new HttpError(429, THROTTLED);
    const user = (await db.select().from(s.users).where(eq(s.users.email, body.email)).limit(1))[0];
    const normalised = body.recoveryKey.toUpperCase();
    const ok = user ? await verifySecret(normalised, user.recoveryHash) : (await burnVerify(normalised), false);
    if (!user || !ok) {
      await recordFailure(db, key);
      throw new HttpError(401, "That email and recovery key do not match");
    }
    const recoveryKey = newRecoveryKey();
    await db.update(s.users).set({ passwordHash: await hashSecret(body.password), recoveryHash: await hashSecret(recoveryKey) }).where(eq(s.users.id, user.id));
    // A password reset ends every existing session.
    await db.delete(s.sessions).where(eq(s.sessions.userId, user.id));
    await clearThrottle(db, key);
    await signIn(req, user.id);
    return NextResponse.json({ ok: true, recoveryKey });
  },

  async "change-password"(_req, raw) {
    const body = changePasswordSchema.parse(raw);
    const user = await requireUser();
    const db = await getDb();
    if (!(await verifySecret(body.currentPassword, user.passwordHash))) throw new HttpError(401, "Your current password is incorrect");
    await db.update(s.users).set({ passwordHash: await hashSecret(body.newPassword) }).where(eq(s.users.id, user.id));
    // Sign out other devices but keep this one.
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (token) await db.delete(s.sessions).where(and(eq(s.sessions.userId, user.id), ne(s.sessions.id, hashToken(token))));
    return NextResponse.json({ ok: true });
  },

  async "change-email"(_req, raw) {
    const body = changeEmailSchema.parse(raw);
    const user = await requireUser();
    const db = await getDb();
    if (!(await verifySecret(body.password, user.passwordHash))) throw new HttpError(401, "Your password is incorrect");
    const taken = (await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, body.email)).limit(1))[0];
    if (taken && taken.id !== user.id) throw new HttpError(409, "That email is already in use");
    await db.update(s.users).set({ email: body.email, dataVersion: sql`${s.users.dataVersion} + 1` }).where(eq(s.users.id, user.id));
    return NextResponse.json({ ok: true });
  },

  async "new-recovery-key"(_req, raw) {
    const body = confirmPasswordSchema.parse(raw);
    const user = await requireUser();
    const db = await getDb();
    if (!(await verifySecret(body.password, user.passwordHash))) throw new HttpError(401, "Your password is incorrect");
    const recoveryKey = newRecoveryKey();
    await db.update(s.users).set({ recoveryHash: await hashSecret(recoveryKey) }).where(eq(s.users.id, user.id));
    return NextResponse.json({ ok: true, recoveryKey });
  },

  async "delete-account"(_req, raw) {
    const body = confirmPasswordSchema.parse(raw);
    const user = await requireUser();
    const db = await getDb();
    if (!(await verifySecret(body.password, user.passwordHash))) throw new HttpError(401, "Your password is incorrect");
    await db.delete(s.users).where(eq(s.users.id, user.id));
    await clearSessionCookie();
    return NextResponse.json({ ok: true });
  },
};

export async function POST(req: Request, ctx: { params: Promise<{ action: string }> }) {
  try {
    assertSameOrigin(req);
    const { action } = await ctx.params;
    const handler = Object.hasOwn(handlers, action) ? handlers[action] : undefined;
    if (!handler) throw new HttpError(404, "Not found");
    const body = await req.json().catch(() => ({}));
    const res = await handler(req, body);
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof ZodError) return NextResponse.json({ error: err.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    console.error("[auth]", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
