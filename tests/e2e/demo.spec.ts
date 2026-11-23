import { execFileSync } from "node:child_process";
import { createClient } from "@libsql/client";
import { expect, test, type Page } from "@playwright/test";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "../../src/lib/demo-accounts";
import { quickAdd, synced } from "./helpers";

/**
 * The optional demo accounts and local demo mode: hidden until seeded, one-click entry from
 * /demo and the sign-in page, and no data from one persona ever visible in another.
 */

const DB = "file:./data/e2e-test.db";
test.describe.configure({ mode: "serial" });

const PROJECTS: Record<string, string[]> = {
  "Aisha Khan": ["Database course", "Final year project", "Part-time job"],
  "Ben Carter": ["Mobile app 2.0", "Code reviews", "Home"],
  "Chloe Martin": ["Bakery rebrand", "Portfolio refresh", "Business admin"],
  "Daniel Okafor": ["Q4 planning", "Hiring", "Team health"],
  "Elena Rossi": ["Marathon training", "Kitchen renovation", "Learn Spanish"],
};

type Snapshot = {
  user: { name: string; email: string };
  projects: { id: string; name: string }[];
  tasks: { id: string; title: string }[];
  habits: { id: string; name: string }[];
  goals: { id: string; title: string }[];
  focusSessions: { id: string }[];
  labels: { id: string }[];
};

const snapshot = (page: Page) => page.evaluate(() => fetch("/api/data").then((r) => r.json())) as Promise<Snapshot>;
const idsOf = (d: Snapshot) => new Set([...d.projects, ...d.tasks, ...d.habits, ...d.goals, ...d.focusSessions, ...d.labels].map((x) => x.id));

/** The data this browser has cached on the device for offline use. */
const cachedSnapshot = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const r = indexedDB.open("keyval-store");
        r.onsuccess = () => {
          const q = r.result.transaction("keyval").objectStore("keyval").get("taskflow:state:v1");
          q.onsuccess = () => resolve(JSON.stringify(q.result ?? null));
          q.onerror = () => resolve("null");
        };
        r.onerror = () => resolve("null");
      }),
  );

test.afterAll(async () => {
  // Leave the shared test database as other tests expect it: no demo accounts.
  const client = createClient({ url: DB });
  await client.execute("DELETE FROM users WHERE email LIKE '%@demo.taskflow.test'");
  client.close();
});

test("before seeding, the demo page explains how to create the accounts and sign-in lists none", async ({ page }) => {
  await page.goto("/demo");
  await expect(page.getByTestId("demo-unavailable")).toContainText("npm run db:seed");
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await expect(page.getByTestId("demo-accounts")).toHaveCount(0);
});

test("the demo endpoint only signs in to demo accounts", async ({ request }) => {
  const other = await request.post("/api/auth/demo", { data: { email: "someone@example.com" } });
  expect(other.status()).toBe(400);
  const missing = await request.post("/api/auth/demo", { data: { email: DEMO_ACCOUNTS[0].email } });
  expect(missing.status()).toBe(404);
});

test("after seeding, every persona opens with one click and sees only its own data", async ({ page, browser }) => {
  test.setTimeout(180000);
  execFileSync("npx", ["tsx", "scripts/seed.mts"], { env: { ...process.env, DATABASE_URL: DB }, stdio: "pipe", shell: true });

  // The sign-in page lists them, without printing the shared password.
  await page.goto("/login");
  const panel = page.getByTestId("demo-accounts");
  await expect(panel.locator("li")).toHaveCount(5);
  await expect(page.locator("body")).not.toContainText(DEMO_PASSWORD);

  await page.goto("/demo");
  await expect(page.getByTestId("demo-personas").locator(":scope > li")).toHaveCount(5);
  await expect(page.locator("body")).not.toContainText(DEMO_PASSWORD);

  // Nor is it anywhere in the HTML or scripts the public pages send to the browser.
  for (const path of ["/welcome", "/demo", "/login"]) {
    const html = await (await page.request.get(path)).text();
    expect(html, path).not.toContain(DEMO_PASSWORD);
    const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
    expect(scripts.length, path).toBeGreaterThan(0);
    for (const src of scripts) expect(await (await page.request.get(src)).text(), src).not.toContain(DEMO_PASSWORD);
  }

  const seen: { name: string; ids: Set<string> }[] = [];
  for (const account of DEMO_ACCOUNTS) {
    const ctx = await browser.newContext({ baseURL: "http://localhost:3100" });
    const p = await ctx.newPage();
    await p.goto("/demo");
    await p.getByRole("button", { name: `Open the demo as ${account.name}, ${account.persona}` }).click();
    await expect(p).toHaveURL(/\/$/);
    await expect(p.getByRole("heading", { level: 1 })).toContainText(account.name.split(" ")[0]);
    const data = await snapshot(p);
    expect(data.user.email).toBe(account.email);
    expect(data.projects.map((x) => x.name).sort()).toEqual([...PROJECTS[account.name]].sort());
    expect(data.tasks.length).toBeGreaterThan(40);
    expect(data.habits.length).toBeGreaterThan(1);
    expect(data.goals.length).toBe(1);
    expect(data.focusSessions.length).toBeGreaterThan(5);
    seen.push({ name: account.name, ids: idsOf(data) });
    await ctx.close();
  }
  // No record belongs to two personas.
  for (let i = 0; i < seen.length; i++) {
    for (let j = i + 1; j < seen.length; j++) {
      const shared = [...seen[i].ids].filter((id) => seen[j].ids.has(id));
      expect(shared, `${seen[i].name} and ${seen[j].name}`).toEqual([]);
    }
  }

  // Password sign-in still works for the demo accounts too.
  const res = await page.request.post("/api/auth/login", { data: { email: DEMO_ACCOUNTS[1].email, password: DEMO_PASSWORD } });
  expect(res.ok()).toBe(true);
});

test("switching demo accounts leaves nothing of the previous one behind", async ({ page }) => {
  test.setTimeout(120000);
  await page.goto("/demo");
  await page.getByRole("button", { name: /Open the demo as Aisha Khan/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Aisha");

  // Something only Aisha has, created in this browser.
  await page.goto("/tasks");
  await quickAdd(page, "Aisha private note");
  await expect(page.getByText("Aisha private note").first()).toBeVisible();
  await synced(page);

  // The account menu labels the demo and leads back to the picker.
  await page.getByRole("button", { name: /account menu/ }).click();
  await expect(page.getByRole("menu")).toContainText("Demo account");
  await page.getByRole("menuitem", { name: "Switch demo account" }).click();
  await expect(page).toHaveURL(/\/demo$/);

  await page.getByRole("button", { name: /Open the demo as Ben Carter/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Ben");
  await synced(page);

  const data = await snapshot(page);
  const text = JSON.stringify(data);
  for (const leak of ["Aisha", "Database course", "Final year project", "Study 2 hours", "Graduate with first-class honours"]) {
    expect(text, leak).not.toContain(leak);
  }
  // The device copy is saved shortly after loading.
  await expect.poll(() => cachedSnapshot(page), { timeout: 10000 }).toContain("ben@demo.taskflow.test");
  const cached = await cachedSnapshot(page);
  for (const leak of ["aisha@demo.taskflow.test", "Aisha private note", "Database course"]) expect(cached, leak).not.toContain(leak);

  for (const route of ["/tasks", "/projects", "/habits", "/goals", "/focus", "/analytics"]) {
    await page.goto(route);
    await page.locator("#main h1").first().waitFor();
    await expect(page.locator("#main"), route).not.toContainText("Aisha");
    await expect(page.locator("#main"), route).not.toContainText("Database course");
  }

  // Ben signed out on purpose: Aisha's account still has her note.
  await page.getByRole("button", { name: /account menu/ }).click();
  await page.getByRole("menuitem", { name: "Switch demo account" }).click();
  await page.getByRole("button", { name: /Open the demo as Aisha Khan/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Aisha");
  const aisha = await snapshot(page);
  expect(aisha.tasks.map((t) => t.title)).toContain("Aisha private note");
});
