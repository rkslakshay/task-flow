import { databaseTarget, isLocalDatabase } from "./index";

export type DbTarget = { url: string; remote: boolean; label: string };

/**
 * Decides whether a maintenance script (migrate, seed) may touch the database in DATABASE_URL.
 *
 * - A local file is used as before, with no flags.
 * - A remote database is refused unless the command says `--remote` AND repeats its host with
 *   `--confirm-host=<host>`, so a production database is never changed by accident.
 * - `--remote` with a local DATABASE_URL is refused too: it means the remote settings were not
 *   loaded, and the local database must not be changed in their place.
 *
 * Throws an Error whose message says exactly what to do. Never includes the auth token.
 */
export function resolveDbTarget(url: string, args: string[], env: { DATABASE_AUTH_TOKEN?: string } = {}): DbTarget {
  const remote = !isLocalDatabase(url);
  const label = databaseTarget(url);
  const wantsRemote = args.includes("--remote");
  const confirm = args.find((a) => a.startsWith("--confirm-host="))?.slice("--confirm-host=".length);

  if (!remote) {
    if (wantsRemote) {
      throw new Error(`--remote was given, but DATABASE_URL points to the local file ${label}. Refusing, so the local database is not changed by mistake. Set DATABASE_URL to the remote database first.`);
    }
    return { url, remote, label };
  }
  if (!wantsRemote) {
    throw new Error(`DATABASE_URL points to the remote database ${label}. To change it, run the command again with: --remote --confirm-host=${label}`);
  }
  if (confirm !== label) {
    throw new Error(`To confirm the target, add --confirm-host=${label} (it must match the host in DATABASE_URL exactly).`);
  }
  if (!env.DATABASE_AUTH_TOKEN && !/[?&]authToken=/.test(url)) {
    throw new Error("DATABASE_AUTH_TOKEN is not set. A remote database needs its access token.");
  }
  return { url, remote, label };
}
