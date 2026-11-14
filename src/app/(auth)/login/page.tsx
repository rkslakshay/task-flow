import { inArray } from "drizzle-orm";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { LoginForm } from "@/components/auth-forms";
import { getDb, schema as s } from "@/db";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { demoModeEnabled } from "@/lib/server/demo-mode";

export const metadata: Metadata = { title: "Sign in" };
// Rendered per request only. Without this, `next build` runs the page to prerender it, and
// the query below would open whatever database the build machine has at data/taskflow.db.
export const dynamic = "force-dynamic";

export default async function Page() {
  // One-click demo sign-in is offered only in local demo mode, and only for accounts that
  // really exist, so it stays hidden until `npm run db:seed`.
  if (!demoModeEnabled((await headers()).get("host"))) return <LoginForm />;
  const db = await getDb();
  const rows = await db.select({ email: s.users.email }).from(s.users).where(inArray(s.users.email, DEMO_ACCOUNTS.map((a) => a.email)));
  const present = new Set(rows.map((r) => r.email));
  return <LoginForm demoAccounts={DEMO_ACCOUNTS.filter((a) => present.has(a.email))} />;
}
