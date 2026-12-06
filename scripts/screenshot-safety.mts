/**
 * Guards for `npm run screenshots`. The capture seeds and serves a throwaway SQLite database;
 * these checks make sure that database can only ever be a fresh file inside the capture's own
 * temporary folder, never one of the real databases, a backup, or a remote database.
 */
import { existsSync, mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The repository root (this file lives in scripts/). */
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Folders whose contents the capture must never touch. */
export const PROTECTED_DIRS = ["data", "backups"].map((d) => path.join(REPO_ROOT, d));

const WORK_PREFIX = "taskflow-screens-";

const norm = (p: string) => {
  const r = path.resolve(p);
  return process.platform === "win32" ? r.toLowerCase() : r;
};
const isInside = (child: string, parent: string) => {
  const rel = path.relative(norm(parent), norm(child));
  return rel === "" || (!!rel && !rel.startsWith("..") && !path.isAbsolute(rel));
};

/** Refuses a folder in the repository (where the real databases and backups live). */
export function assertOutsideRepository(dir: string, what: string) {
  if (isInside(dir, REPO_ROOT)) {
    throw new Error(`Refusing: the ${what} (${dir}) is inside the repository. The screenshot database must live in a temporary folder outside it.`);
  }
}

/**
 * Creates the capture's own empty working folder, by default in the OS temporary folder.
 * `root` may move it elsewhere (SCREENSHOTS_TMP_ROOT), but never into the repository.
 */
export function createWorkDir(root: string = os.tmpdir()): string {
  if (!root?.trim()) throw new Error("Refusing: no temporary folder was given for the screenshot database.");
  assertOutsideRepository(root, "temporary folder");
  const dir = mkdtempSync(path.join(path.resolve(root), WORK_PREFIX));
  assertOutsideRepository(dir, "temporary folder");
  return dir;
}

/** True only for a folder this capture created (used before deleting it). */
export const isWorkDir = (dir: string) => path.basename(dir).startsWith(WORK_PREFIX) && !isInside(dir, REPO_ROOT);

/**
 * Accepts only `file:<path>` pointing at a database file that does not exist yet, inside the
 * capture's own working folder, outside the repository and every protected folder. Anything
 * else (missing, remote, protected, or already existing before the seed) throws before a
 * process is started. After seeding, `mustBeNew: false` re-checks the location only.
 */
export function assertDisposableDatabase(url: string | undefined, workDir: string, { mustBeNew = true } = {}): string {
  if (!url?.trim()) throw new Error("Refusing: the screenshot database URL is missing.");
  if (!url.startsWith("file:")) throw new Error("Refusing: the screenshot database must be a local file, never a remote database.");
  if (/[?&]authToken=/i.test(url)) throw new Error("Refusing: the screenshot database URL carries credentials.");
  const file = path.resolve(url.slice("file:".length).replace(/^\/\/(?=[A-Za-z]:)/, "").replace(/^\/(?=[A-Za-z]:)/, ""));
  for (const dir of PROTECTED_DIRS) {
    if (isInside(file, dir)) throw new Error(`Refusing: ${file} is inside the protected folder ${dir}.`);
  }
  assertOutsideRepository(file, "screenshot database");
  if (!isWorkDir(workDir) || !isInside(file, workDir) || norm(file) === norm(workDir)) {
    throw new Error(`Refusing: ${file} is not inside the capture's own temporary folder.`);
  }
  for (const suffix of mustBeNew ? ["", "-wal", "-shm", "-journal"] : []) {
    if (existsSync(file + suffix)) throw new Error(`Refusing: ${file + suffix} already exists. The screenshot database must be brand new.`);
  }
  return file;
}

/**
 * The environment for the seed and server processes: the parent's, minus anything that could
 * point them at another database (DATABASE_*, TURSO_*, LIBSQL_*) or change who may register,
 * plus the given values. DATABASE_AUTH_TOKEN is set empty so no .env file can supply one.
 */
type Env = Record<string, string | undefined>;

export function isolatedEnv(base: Env, values: Record<string, string>): Env {
  const env: Env = {};
  for (const [k, v] of Object.entries(base)) {
    if (/^(DATABASE_|TURSO_|LIBSQL_|TASKFLOW_|NODE_OPTIONS$)/i.test(k)) continue;
    env[k] = v;
  }
  return { ...env, DATABASE_AUTH_TOKEN: "", ...values };
}
