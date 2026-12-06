import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Safety gate for the opt-in remote tests (`npm run test:remote`). They run only against a
 * database that is positively marked as disposable, and never during `npm test`.
 *
 * The settings live in their own Git-ignored file, `.env.remote-test`, which Next.js never loads
 * (it reads only `.env`, `.env.local`, `.env.<mode>` and `.env.<mode>.local`). So keeping a test
 * database configured never redirects `npm run dev` or `npm start` away from local SQLite.
 *
 * Requirements, read from that file only and never printed:
 *  - DATABASE_URL is a remote libsql:// or https:// URL (never a local file)
 *  - DATABASE_AUTH_TOKEN is set
 *  - TASKFLOW_DISPOSABLE_DB_HOST equals the URL's host exactly (a deliberate second statement)
 *  - the database name contains "disposable" or "test", and nothing suggesting production
 */
export type DisposableTarget = { url: string; token: string; host: string };

export const REMOTE_TEST_ENV_FILE = ".env.remote-test";

/** Reads KEY=value lines; nothing is executed and nothing is added to process.env. */
export function parseEnvFile(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return env;
}

/** The checks themselves, separate from the file so they can be tested without one. */
export function checkDisposableTarget(env: Record<string, string | undefined>): DisposableTarget {
  const url = env.DATABASE_URL ?? "";
  const token = env.DATABASE_AUTH_TOKEN ?? "";
  if (!/^(libsql|https):\/\//.test(url)) throw new Error(`Refusing: DATABASE_URL in ${REMOTE_TEST_ENV_FILE} is not a remote libsql:// or https:// URL.`);
  const host = new URL(url).host;
  if (!token) throw new Error(`Refusing: DATABASE_AUTH_TOKEN is not set in ${REMOTE_TEST_ENV_FILE}.`);
  if (env.TASKFLOW_DISPOSABLE_DB_HOST !== host) throw new Error("Refusing: TASKFLOW_DISPOSABLE_DB_HOST does not match the host in DATABASE_URL.");
  const name = host.split(".")[0];
  if (/prod/i.test(name)) throw new Error(`Refusing: ${host} looks like a production database.`);
  if (!/disposable|test/i.test(name)) throw new Error(`Refusing: ${host} is not named as a disposable or test database.`);
  return { url, token, host };
}

export function loadDisposableTarget(file = path.resolve(process.cwd(), REMOTE_TEST_ENV_FILE)): DisposableTarget {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Error(`Remote tests need ${REMOTE_TEST_ENV_FILE} with DATABASE_URL, DATABASE_AUTH_TOKEN and TASKFLOW_DISPOSABLE_DB_HOST.`);
  }
  return checkDisposableTarget(parseEnvFile(text));
}

/** Email domain used for every account the remote tests create. */
export const TEST_DOMAIN = "remote-test.taskflow.test";
export const isTestEmail = (email: string) => email.endsWith(`@${TEST_DOMAIN}`) || email.endsWith("@demo.taskflow.test") || email === "demo@taskflow.test";
