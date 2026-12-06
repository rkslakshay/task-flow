/**
 * Applies pending database migrations, once, as a deliberate step.
 *
 *   Local file (default, data/taskflow.db):  npm run db:migrate
 *   Remote (Turso):                          npm run db:migrate -- --remote --confirm-host=<host>
 *
 * Pending migrations run in one atomic batch: on failure nothing changes. Running it again on
 * an up-to-date database does nothing. Run it from one place only, before deploying a release
 * that needs the new schema; the deployed app never migrates a remote database itself.
 */
import { createDb, databaseUrl, runMigrations } from "../src/db";
import { resolveDbTarget } from "../src/db/target";

let target;
try {
  target = resolveDbTarget(databaseUrl(), process.argv.slice(2), process.env);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}

console.log(`Target: ${target.remote ? "REMOTE" : "local"} database ${target.label}`);
const holder = await createDb(target.url, process.env.DATABASE_AUTH_TOKEN);
const applied = async () => {
  try {
    return Number((await holder.client.execute("SELECT count(*) AS n FROM __drizzle_migrations")).rows[0].n);
  } catch {
    return 0; // no migrations table yet: a fresh database
  }
};
try {
  const before = await applied();
  await runMigrations(holder);
  const after = await applied();
  console.log(after > before ? `Applied ${after - before} migration(s); ${after} in total.` : `Already up to date (${after} migrations).`);
} catch (err) {
  console.error(`Migration failed; the pending batch was rolled back, so the schema is unchanged.\n${(err as Error).message}`);
  process.exitCode = 1;
} finally {
  holder.client.close();
}
