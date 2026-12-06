import { createHash, timingSafeEqual } from "node:crypto";
import { databaseUrl, isLocalDatabase } from "@/db";

export type RegistrationMode = "open" | "invite" | "closed";

type Env = Record<string, string | undefined>;

/**
 * Who may create an account.
 *
 * - TASKFLOW_REGISTRATION=closed       nobody (existing accounts keep working)
 * - TASKFLOW_REGISTRATION_INVITE_CODE  anyone who knows the code
 * - neither set, local SQLite file     anyone (local development, as before)
 * - neither set, remote database       nobody: a public deployment is never open by accident
 *
 * The code itself never leaves the server: pages only learn which mode applies.
 */
export function registrationMode(env: Env = process.env): RegistrationMode {
  if (env.TASKFLOW_REGISTRATION?.trim().toLowerCase() === "closed") return "closed";
  if (env.TASKFLOW_REGISTRATION_INVITE_CODE?.trim()) return "invite";
  // Through databaseUrl, so a hosted copy with a missing or local DATABASE_URL fails closed here too.
  return isLocalDatabase(databaseUrl(env === process.env ? env : { ...process.env, ...env })) ? "open" : "closed";
}

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

/** Constant-time comparison (hashing first makes the lengths equal). */
export function inviteCodeMatches(given: string | undefined, env: Env = process.env): boolean {
  const code = env.TASKFLOW_REGISTRATION_INVITE_CODE?.trim();
  if (!code || !given) return false;
  return timingSafeEqual(digest(given.trim()), digest(code));
}
