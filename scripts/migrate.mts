import { createDb, databaseUrl, runMigrations } from "../src/db";

const holder = createDb(databaseUrl(), process.env.DATABASE_AUTH_TOKEN);
await runMigrations(holder);
holder.client.close();
console.log(`Migrations applied to ${databaseUrl()}`);
