import { execFileSync } from "node:child_process";
import { createClient } from "@libsql/client";
import { expect, test } from "@playwright/test";

/** The optional demo accounts: hidden until seeded, then listed with one-click sign-in. */

const DB = "file:./data/e2e-test.db";
test.describe.configure({ mode: "serial" });

test.afterAll(async () => {
  // Leave the shared test database as other tests expect it: no demo accounts.
  const client = createClient({ url: DB });
  await client.execute("DELETE FROM users WHERE email LIKE '%@demo.taskflow.test'");
  client.close();
});

test("login page shows no demo accounts until they are created", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await expect(page.getByTestId("demo-accounts")).toHaveCount(0);
});

test("after seeding, five demo accounts are listed and each signs in to its own data", async ({ page, browser }) => {
  test.setTimeout(120000);
  execFileSync("npx", ["tsx", "scripts/seed.mts"], { env: { ...process.env, DATABASE_URL: DB }, stdio: "pipe", shell: true });

  await page.goto("/login");
  const panel = page.getByTestId("demo-accounts");
  await expect(panel.locator("li")).toHaveCount(5);
  await expect(panel).toContainText("taskflow-demo");

  for (const [name, project] of [["Aisha Khan", "Database course"], ["Daniel Okafor", "Q4 planning"]] as const) {
    const ctx = await browser.newContext({ baseURL: "http://localhost:3100" });
    const p = await ctx.newPage();
    await p.goto("/login");
    await p.getByRole("button", { name: new RegExp(`Sign in as ${name}`) }).click();
    await expect(p.getByRole("heading", { level: 1 })).toContainText(name.split(" ")[0]);
    const data = await p.evaluate(() => fetch("/api/data").then((r) => r.json()));
    expect(data.user.name).toBe(name);
    expect(data.projects.map((x: { name: string }) => x.name)).toContain(project);
    expect(data.tasks.length).toBeGreaterThan(40);
    expect(data.habits.length).toBeGreaterThan(1);
    await ctx.close();
  }
});
