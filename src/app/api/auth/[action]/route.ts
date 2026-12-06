import { randomUUID } from "node:crypto";
import { and, eq, ne, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, schema as s, TransientDbError, withDbRetry } from "@/db";
import { changeEmailSchema, changePasswordSchema, confirmPasswordSchema, loginSchema, recoverSchema, registerSchema } from "@/lib/auth-schemas";
import { assertSameOrigin, errorBody, HttpError } from "@/lib/server/api";
import { deleteAccount } from "@/lib/server/cascade";
import {
  burnVerify,
  clearSessionCookie,
  createSession,
  deleteCurrentSession,
  getSessionUser,
  hashSecret,
  hashToken,
  isSecureRequest,
  newRecoveryKey,
  setSessionCookie,
  verifySecret,
  SESSION_COOKIE,
} from "@/lib/server/auth";
import { DEFAULT_SETTINGS } from "@/lib/types";
import { DEMO_EMAIL_DOMAIN, isDemoEmail, isReservedDemoAddress } from "@/lib/demo-accounts";
import { assertWritable } from "@/lib/server/read-only";
import { demoModeEnabled } from "@/lib/server/demo-mode";
import { accountLimit, addressLimit, claim, clearLimit, registerLimit, release } from "@/lib/server/rate-limit";
import { inviteCodeMatches, registrationMode } from "@/lib/server/registration";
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

/** Shared demo accounts are used by many people, so nobody may lock the others out of one. */
const assertNotDemo = assertWritable;

/** Demo addresses are reserved, so an ordinary account can never become (or pose as) a shared one. */
function assertNotReservedAddress(email: string) {
  if (isReservedDemoAddress(email)) throw new HttpError(400, `Addresses at ${DEMO_EMAIL_DOMAIN} are reserved for the shared demo accounts.`);
}

type Handler = (req: Request, body: unknown) => Promise<Response>;

const handlers: Record<string, Handler> = {
  async register(_req, raw) {
    const mode = registrationMode();
    if (mode === "closed") throw new HttpError(403, "New accounts are not being accepted here.");
    const body = registerSchema.parse(raw);
    assertNotReservedAddress(body.email);
    const db = await getDb();
    if (mode === "invite") {
      // Every attempt counts, so invite codes can't be guessed and accounts can't be made in bulk.
      // (Open registration only exists on a local install, where there is nothing to protect.)
      if (!(await claim(db, registerLimit(_req)))) throw new HttpError(429, "Too many attempts. Please wait an hour and try again.");
      if (!inviteCodeMatches(body.inviteCode)) throw new HttpError(403, "That invite code is not valid.");
    }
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
    // Failures are limited per address and per account. Shared demo accounts have a public
    // password, so they get no per-account lock that a stranger could trigger for everyone.
    // Each attempt is claimed before the password is checked, so a burst of simultaneous
    // guesses can't all slip past the limit; a successful sign-in gives its claim back.
    const byAddress = addressLimit("login", req);
    const byAccount = isDemoEmail(body.email) ? null : accountLimit("login", body.email);
    const addressOk = await claim(db, byAddress);
    const accountOk = byAccount ? await claim(db, byAccount) : true;
    if (!addressOk || !accountOk) throw new HttpError(429, THROTTLED);
    const user = (await db.select().from(s.users).where(eq(s.users.email, body.email)).limit(1))[0];
    const ok = user ? await verifySecret(body.password, user.passwordHash) : (await burnVerify(body.password), false);
    if (!user || !ok) throw new HttpError(401, "Incorrect email or password");
    await release(db, byAddress.key);
    if (byAccount) await clearLimit(db, byAccount.key);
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
    // A demo account's recovery key is random and never shown, but a reset would also lock every
    // other visitor out, so it is refused outright.
    assertNotDemo({ email: body.email });
    const db = await getDb();
    const byAddress = addressLimit("recover", req);
    const byAccount = accountLimit("recover", body.email);
    const addressOk = await claim(db, byAddress);
    const accountOk = await claim(db, byAccount);
    if (!addressOk || !accountOk) throw new HttpError(429, THROTTLED);
    const user = (await db.select().from(s.users).where(eq(s.users.email, body.email)).limit(1))[0];
    const normalised = body.recoveryKey.toUpperCase();
    const ok = user ? await verifySecret(normalised, user.recoveryHash) : (await burnVerify(normalised), false);
    if (!user || !ok) throw new HttpError(401, "That email and recovery key do not match");
    await release(db, byAddress.key);
    const recoveryKey = newRecoveryKey();
    await db.update(s.users).set({ passwordHash: await hashSecret(body.password), recoveryHash: await hashSecret(recoveryKey) }).where(eq(s.users.id, user.id));
    // A password reset ends every existing session.
    await db.delete(s.sessions).where(eq(s.sessions.userId, user.id));
    await clearLimit(db, byAccount.key);
    await signIn(req, user.id);
    return NextResponse.json({ ok: true, recoveryKey });
  },

  async "change-password"(_req, raw) {
    const body = changePasswordSchema.parse(raw);
    const user = await requireUser();
    assertNotDemo(user);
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
    assertNotDemo(user);
    assertNotReservedAddress(body.email);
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
    assertNotDemo(user);
    const db = await getDb();
    if (!(await verifySecret(body.password, user.passwordHash))) throw new HttpError(401, "Your password is incorrect");
    const recoveryKey = newRecoveryKey();
    await db.update(s.users).set({ recoveryHash: await hashSecret(recoveryKey) }).where(eq(s.users.id, user.id));
    return NextResponse.json({ ok: true, recoveryKey });
  },

  async "delete-account"(_req, raw) {
    const body = confirmPasswordSchema.parse(raw);
    const user = await requireUser();
    assertNotDemo(user);
    const db = await getDb();
    if (!(await verifySecret(body.password, user.passwordHash))) throw new HttpError(401, "Your password is incorrect");
    await withDbRetry(() => db.transaction((tx) => deleteAccount(tx, user.id)));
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
    if (err instanceof HttpError) return NextResponse.json(errorBody(err), { status: err.status });
    if (err instanceof ZodError) return NextResponse.json({ error: err.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    if (err instanceof TransientDbError) return NextResponse.json({ error: err.message }, { status: 503, headers: { "Retry-After": "2" } });
    console.error("[auth]", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
