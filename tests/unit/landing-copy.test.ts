import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * The landing page states where data lives according to how this copy runs: a local SQLite file,
 * or a hosted (remote) database. Rendered on the server with no visitor signed in, so no database
 * is ever opened; the remote URL below is never contacted.
 */
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));

async function render(databaseUrl: string) {
  vi.resetModules();
  process.env.DATABASE_URL = databaseUrl;
  const { default: WelcomePage } = await import("@/app/welcome/page");
  return renderToStaticMarkup(await WelcomePage());
}

const saved = process.env.DATABASE_URL;
afterEach(() => {
  if (saved === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = saved;
});

describe("the landing page", () => {
  it("run locally, says the data lives on this computer in one SQLite file", async () => {
    const html = await render("file:./data/landing-test-never-opened.db");
    expect(html).toContain("Your data stays on your machine");
    expect(html).toContain("The server and its database live on your computer");
    expect(html).toContain("data/taskflow.db");
    expect(html).toContain("Everything above runs on one computer.");
    expect(html).not.toContain("hosted SQLite database");
  });

  it("hosted on a remote database, never claims the data is on the visitor's computer", async () => {
    const html = await render("libsql://landing-test.invalid");
    for (const local of [
      "Your data stays on your machine",
      "live on your computer",
      "Your data sits in one SQLite file on your own computer",
      "Everything above runs on one computer.",
      "TaskFlow server, on your computer",
      "data/taskflow.db",
      "backups are one command",
    ]) {
      expect(html, local).not.toContain(local);
    }
    expect(html).toContain("Where your data lives");
    expect(html).toContain("runs on a server with a hosted SQLite database");
    expect(html).toContain("Each account can download and restore its own backup");
    // Still honest about what it does not do, and claims nothing it can't back up.
    expect(html).toContain("There is no sharing or collaboration between accounts");
    for (const unsupported of ["end-to-end encrypt", "collaborat" + "e in real time", "cloud sync between all your"]) expect(html).not.toContain(unsupported);
  });

  it("the page description is true in both modes", async () => {
    const { metadata } = await import("@/app/welcome/page");
    expect(String(metadata.description)).not.toContain("Runs on your own computer,");
    expect(String(metadata.description)).toContain("on your own computer or a server of your choice");
  });
});
