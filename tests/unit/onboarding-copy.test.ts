import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The getting-started checklist says where data lives according to how this copy runs: a local
 * SQLite file, or a hosted database. The app layout decides on the server and passes only that
 * flag down. Rendered on the server; no database is opened and the remote URL is never contacted.
 */
vi.mock("@/lib/server/auth", () => ({ getSessionUser: async () => ({ id: "u1", email: "sam@example.test" }) }));
vi.mock("@/components/shell/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => children }));

const LOCAL = "Your data lives on this computer";
const HOSTED = "hosted database";

async function renderDashboardChecklist(databaseUrl: string) {
  vi.resetModules();
  process.env.DATABASE_URL = databaseUrl;
  // A brand-new, empty account with the checklist showing.
  const empty = { user: { settings: { onboardingDismissed: false } }, tasks: [], projects: [], focusSessions: [], habitLogs: [], habits: [] };
  vi.doMock("@/lib/client/store", () => ({ dispatch: () => true, useData: (select: (d: typeof empty) => unknown) => select(empty) }));
  const { GetStarted } = await import("@/components/onboarding");
  const { default: AppLayout } = await import("@/app/(app)/layout");
  return renderToStaticMarkup(await AppLayout({ children: createElement(GetStarted) }));
}

const saved = process.env.DATABASE_URL;
afterEach(() => {
  if (saved === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = saved;
});

describe("the getting-started backup step", () => {
  it("run locally, says the data lives on this computer", async () => {
    const html = await renderDashboardChecklist("file:./data/onboarding-test-never-opened.db");
    expect(html).toContain("Download a backup");
    expect(html).toContain(LOCAL);
    expect(html).not.toContain(HOSTED);
  });

  it("hosted on a remote database, says it is kept in the hosted database and never claims this computer", async () => {
    const html = await renderDashboardChecklist("libsql://onboarding-test.invalid");
    expect(html).toContain("Download a backup");
    expect(html).toContain("Your data is kept in this copy&#x27;s hosted database");
    expect(html).not.toContain(LOCAL);
    // Nothing about the connection reaches the page.
    for (const secret of ["onboarding-test.invalid", "libsql", "turso", "Turso"]) expect(html).not.toContain(secret);
  });

  it("the hint itself depends only on the flag", async () => {
    const { backupHint } = await import("@/components/onboarding");
    expect(backupHint(false)).toContain(LOCAL);
    expect(backupHint(true)).toContain(HOSTED);
    expect(backupHint(true)).not.toContain("this computer");
  });
});
