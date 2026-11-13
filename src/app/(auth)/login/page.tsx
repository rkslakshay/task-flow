import { inArray } from "drizzle-orm";
import type { Metadata } from "next";
import { LoginForm } from "@/components/auth-forms";
import { getDb, schema as s } from "@/db";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "@/lib/demo-accounts";

export const metadata: Metadata = { title: "Sign in" };
// Rendered per request only. Without this, `next build` runs the page to prerender it, and
// the query below would open whatever database the build machine has at data/taskflow.db.
export const dynamic = "force-dynamic";

export default async function Page() {
  // Only accounts that really exist are listed, so this stays hidden until `npm run db:seed`.
  const db = await getDb();
  const rows = await db.select({ email: s.users.email }).from(s.users).where(inArray(s.users.email, DEMO_ACCOUNTS.map((a) => a.email)));
  const present = new Set(rows.map((r) => r.email));
  const demoAccounts = DEMO_ACCOUNTS.filter((a) => present.has(a.email));
  return <LoginForm demoAccounts={demoAccounts} demoPassword={DEMO_PASSWORD} />;
}
