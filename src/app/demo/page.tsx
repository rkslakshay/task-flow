import { inArray } from "drizzle-orm";
import { ArrowLeft, FlaskConical } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { DemoPicker } from "@/components/demo-picker";
import { Logo } from "@/components/icons";
import { buttonStyles } from "@/components/styles";
import { getDb, schema as s } from "@/db";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { getSessionUser } from "@/lib/server/auth";
import { demoModeEnabled } from "@/lib/server/demo-mode";

export const metadata: Metadata = { title: "Demo accounts" };
// Reads the database and the request host, so it is never prerendered at build time.
export const dynamic = "force-dynamic";

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div data-testid="demo-unavailable" className="mx-auto max-w-xl rounded-xl border border-line bg-surface p-6">
      <h2 className="text-[15px] font-semibold">{title}</h2>
      <div className="mt-2 space-y-3 text-[13px] leading-relaxed text-muted">{children}</div>
    </div>
  );
}

const Code = ({ children }: { children: React.ReactNode }) => <code className="rounded bg-surface-3 px-1.5 py-0.5 font-mono text-[12px] text-ink">{children}</code>;

export default async function DemoPage() {
  const enabled = demoModeEnabled((await headers()).get("host"));
  const user = await getSessionUser();
  let accounts = DEMO_ACCOUNTS;
  if (enabled) {
    const db = await getDb();
    const rows = await db.select({ email: s.users.email }).from(s.users).where(inArray(s.users.email, DEMO_ACCOUNTS.map((a) => a.email)));
    const present = new Set(rows.map((r) => r.email));
    accounts = DEMO_ACCOUNTS.filter((a) => present.has(a.email));
  }

  return (
    <div className="min-h-dvh">
      <header className="border-b border-line">
        <nav aria-label="Main" className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:px-6">
          <Link href="/welcome" className="flex items-center gap-2 font-semibold tracking-tight">
            <Logo className="size-7" />
            TaskFlow
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <Link href="/welcome" className={buttonStyles({ variant: "ghost", size: "sm" })}><ArrowLeft /> Home</Link>
            {user ? (
              <Link href="/" className={buttonStyles({ variant: "secondary", size: "sm" })}>Back to my workspace</Link>
            ) : (
              <Link href="/login" className={buttonStyles({ variant: "secondary", size: "sm" })}>Sign in</Link>
            )}
          </div>
        </nav>
      </header>

      <main className="relative px-4 pb-20 pt-12 sm:px-6">
        <div aria-hidden="true" className="page-glow" style={{ height: 380, background: "radial-gradient(50% 100% at 50% 0%, var(--glow), transparent 70%)" }} />
        <div className="relative mx-auto max-w-6xl">
          <div className="mx-auto max-w-2xl text-center">
            <p className="inline-flex items-center gap-2 rounded-full border border-line-strong bg-surface/70 px-3 py-1 text-xs text-muted">
              <FlaskConical className="size-3.5 text-accent" aria-hidden="true" />
              Shared, read-only demo
            </p>
            <h1 className="mt-5 text-balance text-[32px] font-semibold leading-tight tracking-tight sm:text-[42px]">Pick someone to be for a while</h1>
            <p className="mt-4 text-[15px] leading-relaxed text-muted">
              Five ready-made accounts, each with its own projects, tasks, habits, focus history and goals. They are completely separate: nothing one of them does appears in another.
            </p>
          </div>

          <div className="mt-12">
            {!enabled ? (
              <Notice title="The demo is not available on this server">
                <p>One-click demo sign-in only works when TaskFlow is opened on the computer it runs on, so the shared demo password is never handed out on a public server.</p>
                <p>
                  To try it, run TaskFlow locally and open <Code>http://localhost:3000/demo</Code>. Server owners can turn it on deliberately with <Code>TASKFLOW_DEMO_MODE=on</Code>.
                </p>
                <p>
                  <Link href="/register" className="text-ink underline underline-offset-2">Create your own account</Link> instead.
                </p>
              </Notice>
            ) : accounts.length === 0 ? (
              <Notice title="The demo accounts have not been created yet">
                <p>They are optional and never created automatically. Run this once in the project folder, then reload this page:</p>
                <p><Code>npm run db:seed</Code></p>
                <p>It adds five clearly labelled accounts and touches no other account.</p>
              </Notice>
            ) : (
              <>
                {user && (
                  <p className="mx-auto mb-6 max-w-2xl rounded-lg border border-line bg-surface px-4 py-2.5 text-center text-[13px] text-muted">
                    You are signed in as <span className="text-ink">{user.name}</span>. Opening a demo account signs you out first.
                  </p>
                )}
                <p data-testid="demo-shared-notice" className="mx-auto mb-6 max-w-2xl rounded-lg border border-line bg-surface px-4 py-2.5 text-center text-[13px] text-muted">
                  These five personas hold example data and are <span className="text-ink">shared and read-only</span>: explore every screen, but changes can&apos;t be saved to them. Each persona only ever sees its own data. To create and manage your own tasks, <Link href="/login" className="text-ink underline underline-offset-2">sign in to your own account</Link>.
                </p>
                <DemoPicker accounts={accounts} />
                <p className="mx-auto mt-8 max-w-2xl text-center text-xs leading-relaxed text-faint">
                  Nothing you do in a demo account is saved, so every visitor sees the same example data. To come back here from inside the app, choose “Switch persona” in the banner or “Switch demo account” in the account menu.
                </p>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
