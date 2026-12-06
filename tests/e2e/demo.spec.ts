import { execFileSync } from "node:child_process";
import { createClient } from "@libsql/client";
import { expect, test, type Page } from "@playwright/test";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "../../src/lib/demo-accounts";
import { centre, drag, registerUser, synced } from "./helpers";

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

  // Something only Aisha has, loaded into this browser. (Demo accounts are read-only, so this is
  // her seeded data rather than something created here.)
  await page.goto("/tasks");
  await expect(page.getByText("Lecture notes", { exact: false }).first()).toBeVisible();
  await synced(page);
  await expect.poll(() => cachedSnapshot(page), { timeout: 10000 }).toContain("aisha@demo.taskflow.test");
  const aishaBefore = await snapshot(page);

  // The account menu labels the demo and leads back to the picker.
  await page.getByRole("button", { name: /account menu/ }).click();
  await expect(page.getByRole("menu")).toContainText("Shared demo account");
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
  for (const leak of ["aisha@demo.taskflow.test", "Database course", "Lecture notes"]) expect(cached, leak).not.toContain(leak);

  for (const route of ["/tasks", "/projects", "/habits", "/goals", "/focus", "/analytics"]) {
    await page.goto(route);
    await page.locator("#main h1").first().waitFor();
    await expect(page.locator("#main"), route).not.toContainText("Aisha");
    await expect(page.locator("#main"), route).not.toContainText("Database course");
  }

  // Back to Aisha: her account is exactly as it was.
  await page.getByRole("button", { name: /account menu/ }).click();
  await page.getByRole("menuitem", { name: "Switch demo account" }).click();
  await page.getByRole("button", { name: /Open the demo as Aisha Khan/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Aisha");
  const aisha = await snapshot(page);
  expect(aisha.tasks.map((t) => t.id).sort()).toEqual(aishaBefore.tasks.map((t) => t.id).sort());
});

test("demo accounts are read-only: clearly labelled, nothing to add, and the server refuses changes", async ({ page }) => {
  test.setTimeout(120000);
  await page.goto("/demo");
  await page.getByRole("button", { name: /Open the demo as Ben Carter/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Ben");
  await synced(page);
  const before = await snapshot(page);

  // Labelled on every screen, and viewing still works everywhere.
  for (const route of ["/", "/tasks", "/board", "/projects", "/habits", "/goals", "/analytics"]) {
    await page.goto(route);
    await page.locator("#main h1").first().waitFor();
    await expect(page.getByTestId("read-only-banner"), route).toContainText("Read-only demo");
  }
  await expect(page.getByRole("button", { name: "New task" })).toHaveCount(0);

  // Search and filters keep working.
  await page.goto("/tasks");
  await page.getByRole("button", { name: /Search or run a command/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("option", { name: "New task" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // The C shortcut explains instead of opening an editor that could not save.
  await page.locator("body").press("c");
  await expect(page.getByText("shared demo account", { exact: false }).first()).toBeVisible();
  await expect(page.getByLabel("Describe your task")).toHaveCount(0);

  // Settings: visible but locked; backup download still offered.
  await page.goto("/settings");
  await expect(page.getByTestId("settings-read-only")).toBeVisible();
  await expect(page.getByRole("button", { name: "Import or restore" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Download backup" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Change password" })).toHaveCount(0);

  // Calling the API directly, around the interface, is refused by the server.
  const direct = await page.evaluate(async () => {
    const res = await fetch("/api/commands", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ commands: [{ type: "task.create", data: { id: crypto.randomUUID(), title: "Injected", createdAt: new Date().toISOString() } }] }) });
    return { status: res.status, body: await res.json() };
  });
  expect(direct.status).toBe(403);
  expect(direct.body.code).toBe("read_only");

  // A queue left on the device (say, from editing offline) is refused, discarded with an
  // explanation, and never reaches the account.
  await page.evaluate(() => {
    const at = new Date().toISOString();
    localStorage.setItem("taskflow:queue:v1", JSON.stringify([{ type: "task.create", data: { id: crypto.randomUUID(), title: "Queued while offline", createdAt: at } }]));
  });
  await page.reload();
  await expect(page.getByText("shared demo account", { exact: false }).first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("taskflow:queue:v1") ?? "[]").length), { timeout: 15000 }).toBe(0);
  await expect(page.getByText("Queued while offline")).toHaveCount(0);

  const after = await snapshot(page);
  expect(after.tasks.map((t) => t.id).sort()).toEqual(before.tasks.map((t) => t.id).sort());
  expect(after.tasks.map((t) => t.title)).not.toContain("Injected");
  expect(after.tasks.map((t) => t.title)).not.toContain("Queued while offline");
});

async function openDemo(page: Page, name: string) {
  await page.goto("/demo");
  await page.getByRole("button", { name: new RegExp(`Open the demo as ${name}`) }).click();
  await expect(page.getByTestId("read-only-banner")).toBeVisible();
  await synced(page);
}

test("the demo page says the shared personas are read-only, and how to get an editable account", async ({ page }) => {
  await page.goto("/demo");
  const notice = page.getByTestId("demo-shared-notice");
  await expect(notice).toContainText("read-only");
  await expect(notice).toContainText("can't be saved");
  await expect(notice.getByRole("link", { name: "sign in to your own account" })).toHaveAttribute("href", "/login");
  await expect(page.locator("body")).not.toContainText("changes you make");
  await expect(page.locator("body")).not.toContainText("saved to that demo account");
});

test("a demo account is never offered a control that could only be refused", async ({ page }) => {
  test.setTimeout(120000);
  await openDemo(page, "Ben Carter");
  const data = await snapshot(page);

  // Dashboard: no quick-capture input, a plain explanation instead, and no success toast.
  await expect(page.getByTestId("capture-read-only")).toBeVisible();
  await expect(page.getByLabel("Describe your task")).toHaveCount(0);

  // Board: no add buttons, and the subtitle no longer promises saved moves.
  await page.goto("/board");
  await expect(page.locator("#main")).toContainText("read-only, so cards can't be moved");
  await expect(page.getByRole("button", { name: /^Add task to/ })).toHaveCount(0);

  // Tasks: no bulk selection and no way to save or delete views; search and filters stay.
  await page.goto("/tasks");
  await page.locator("#main h1").first().waitFor();
  await expect(page.getByRole("button", { name: "Select" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Save view/ })).toHaveCount(0);
  await expect(page.getByLabel("Search tasks")).toBeEditable();
  await expect(page.getByRole("button", { name: "Filter" })).toBeEnabled();

  // A task opened directly: every detail readable, nothing editable, no mutation actions.
  const withSubtasks = data.tasks.find((t) => data.tasks.some((s) => (s as { parentId?: string }).parentId === t.id)) ?? data.tasks[0];
  await page.goto(`/tasks?task=${withSubtasks.id}`);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Read-only: this shared demo account can't save changes.");
  await expect(dialog).not.toContainText("Changes save automatically");
  for (const action of ["Duplicate", "Archive", "Restore", "Delete"]) await expect(dialog.getByRole("button", { name: action, exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: /^Delete subtask/ })).toHaveCount(0);
  await expect(dialog.getByLabel("Add subtask")).toHaveCount(0);
  await expect(dialog.getByLabel("Task title")).toHaveValue(withSubtasks.title);
  await expect(dialog.getByLabel("Task title")).not.toBeEditable();
  await expect(dialog.getByLabel("Description")).not.toBeEditable();
  await expect(dialog.getByRole("combobox", { name: "Status" })).toBeDisabled();
  await expect(dialog.getByRole("combobox", { name: "Priority" })).toBeDisabled();
  await expect(dialog.getByLabel("Due date")).toBeDisabled();
  // Typing changes nothing and nothing pretends to save.
  await dialog.getByLabel("Task title").click();
  await page.keyboard.type("defaced");
  await expect(dialog.getByLabel("Task title")).toHaveValue(withSubtasks.title);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Calendar: the tray explains instead of inviting a drag; a day click explains, opens nothing.
  await page.goto("/calendar");
  await expect(page.locator("#main")).toContainText("Not yet scheduled (read-only demo)");
  await expect(page.locator("#main")).not.toContainText("Drag onto the calendar");

  // Command palette: no theme switch (an account setting), but search and navigation remain.
  await page.getByRole("button", { name: /Search or run a command/ }).click();
  await expect(page.getByRole("option", { name: /Switch to (dark|light) mode/ })).toHaveCount(0);
  await expect(page.getByRole("option", { name: "New task" })).toHaveCount(0);
  await expect(page.getByRole("option", { name: "Tasks" }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /account menu/ }).click();
  await expect(page.getByRole("menuitem", { name: /(Dark|Light) mode/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Settings: switches and colour swatches are disabled and look it; backup and sign-out stay.
  await page.goto("/settings");
  const sw = page.getByRole("switch", { name: "Focus notifications" });
  await expect(sw).toBeDisabled();
  expect(Number(await sw.evaluate((el) => getComputedStyle(el).opacity))).toBeLessThan(0.6);
  const swatch = page.getByRole("button", { name: /^Colour of / }).first();
  if (await swatch.count()) {
    await expect(swatch).toBeDisabled();
    expect(Number(await swatch.evaluate((el) => getComputedStyle(el).opacity))).toBeLessThan(0.6);
  }
  await expect(page.getByRole("link", { name: "Download backup" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeEnabled();

  // No success toast appeared anywhere along the way, and the account is unchanged.
  await expect(page.locator("[data-sonner-toast][data-type=success]")).toHaveCount(0);
  const after = await snapshot(page);
  expect(after.tasks.map((t) => `${t.id}:${t.title}`).sort()).toEqual(data.tasks.map((t) => `${t.id}:${t.title}`).sort());
});

test("the read-only banner meets WCAG AA contrast (4.5:1) in the light and dark themes", async ({ page }) => {
  await openDemo(page, "Ben Carter");
  const measure = () =>
    page.evaluate(() => {
      // Composite exactly as the browser paints: the page background, then the tinted strip.
      const ctx = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
      const pixel = (...fills: string[]) => {
        ctx.clearRect(0, 0, 1, 1);
        for (const f of fills) { ctx.fillStyle = f; ctx.fillRect(0, 0, 1, 1); }
        return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      };
      const lum = (c: number[]) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const ratio = (a: number[], b: number[]) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
      const banner = document.querySelector("[data-testid='read-only-banner']")!;
      const bg = pixel(getComputedStyle(document.body).backgroundColor, getComputedStyle(banner).backgroundColor);
      const [label, body] = banner.querySelectorAll("span");
      const link = banner.querySelector("button")!;
      return { label: ratio(pixel(getComputedStyle(label).color), bg), body: ratio(pixel(getComputedStyle(body).color), bg), link: ratio(pixel(getComputedStyle(link).color), bg) };
    });
  const light = await measure();
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
  const dark = await measure();
  console.log(`banner contrast light ${JSON.stringify(light)} dark ${JSON.stringify(dark)}`);
  for (const [name, r] of Object.entries({ ...Object.fromEntries(Object.entries(light).map(([k, v]) => [`light ${k}`, v])), ...Object.fromEntries(Object.entries(dark).map(([k, v]) => [`dark ${k}`, v])) })) {
    expect(r, name).toBeGreaterThanOrEqual(4.5);
  }
});

test("an ordinary account keeps every editing control the demo hides", async ({ page }) => {
  test.setTimeout(90000);
  await registerUser(page);
  await expect(page.getByTestId("read-only-banner")).toHaveCount(0);
  await expect(page.getByLabel("Describe your task").first()).toBeEditable();
  await page.goto("/board");
  await expect(page.getByRole("button", { name: /^Add task to/ })).toHaveCount(4);
  await page.goto("/tasks");
  await page.locator("#main h1").first().waitFor();
  await page.getByRole("button", { name: "New task" }).first().click();
  await page.getByRole("dialog").getByLabel("Describe your task").fill("Mine to edit");
  await page.getByRole("dialog").getByRole("button", { name: "Save task" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("button", { name: "Select" })).toBeVisible();
  const myRow = page.getByTestId("task-row").filter({ hasText: "Mine to edit" });
  await expect(myRow.getByRole("checkbox").first()).toBeEnabled();
  await myRow.getByRole("button", { name: /^Actions for / }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Open", "Duplicate", "Focus on this", "Archive", "Delete"]);
  await page.keyboard.press("Escape");
  const created = (await snapshot(page)).tasks.find((t) => t.title === "Mine to edit")!;
  // The task has no date, so it waits in the calendar tray with a drag grip (the same selector
  // the demo test expects to find nothing for).
  await page.goto("/calendar");
  await expect(page.locator("#main")).toContainText("Drag onto the calendar");
  await expect(page.locator("#main .lucide-grip-vertical").first()).toBeVisible();
  await page.goto(`/tasks?task=${created.id}`);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Changes save automatically.");
  await expect(dialog.getByLabel("Task title")).toBeEditable();
  await expect(dialog.getByRole("combobox", { name: "Status" })).toBeEnabled();
  for (const action of ["Duplicate", "Archive", "Delete"]) await expect(dialog.getByRole("button", { name: action, exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Add label" })).toBeVisible();
  await dialog.getByRole("button", { name: "More options" }).click();
  await expect(dialog.getByRole("button", { name: "New category" })).toBeVisible();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("dialog", { name: "Delete this task?" }).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Task deleted" })).toBeVisible();
  await page.getByRole("button", { name: /Search or run a command/ }).click();
  await expect(page.getByRole("option", { name: /Switch to (dark|light) mode/ })).toHaveCount(1);
});

test("habits, goals, projects, notifications and the remaining task-dialog controls are read-only for a demo account", async ({ page }) => {
  test.setTimeout(120000);
  // /demo itself: neutral wording that is also true on a public server.
  await page.goto("/demo");
  await expect(page.locator("main")).toContainText("Shared, read-only demo");
  await expect(page.locator("main")).not.toContainText("Local demo mode");

  // One notification for Ben, written straight into this throwaway test database.
  const ben = DEMO_ACCOUNTS.find((a) => a.name === "Ben Carter")!;
  const client = createClient({ url: DB });
  const [{ id: benId }] = (await client.execute({ sql: "SELECT id FROM users WHERE email = ?", args: [ben.email] })).rows as unknown as { id: string }[];
  await client.execute({ sql: "INSERT INTO notifications (id, user_id, type, title, body, href, dedupe_key, created_at) VALUES (?, ?, 'system', 'Demo notice', 'Seen by every visitor', NULL, ?, ?)", args: [crypto.randomUUID(), benId, `e2e:${Date.now()}`, new Date().toISOString()] });
  client.close();

  await openDemo(page, "Ben Carter");
  const before = await snapshot(page);

  // Notifications: readable; no bulk actions or dismiss; opening one saves nothing and shows no refusal.
  await page.goto("/notifications");
  await expect(page.locator("#main")).toContainText("Demo notice");
  await expect(page.getByRole("button", { name: /Mark all read/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Clear$/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Dismiss / })).toHaveCount(0);
  await page.getByRole("button", { name: /Demo notice/ }).click();
  await expect(page.getByText("shared demo account", { exact: false })).toHaveCount(0);

  // Task rows: the completion ring is disabled, and the row menu keeps only Open and Focus.
  await page.goto("/tasks");
  const row = page.getByTestId("task-row").first();
  await expect(row.getByRole("checkbox").first()).toBeDisabled();
  await row.getByRole("button", { name: /^Actions for / }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Open", "Focus on this"]);
  await page.keyboard.press("Escape");

  // Habits: history readable, check-ins disabled, no edit/archive/delete menu.
  await page.goto("/habits");
  const card = page.getByTestId("habit-card").first();
  await expect(card).toBeVisible();
  const dayButtons = card.getByRole("button", { name: / on (Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day$/ });
  await expect(dayButtons).toHaveCount(7);
  for (const b of await dayButtons.all()) await expect(b).toBeDisabled();
  await expect(page.getByRole("button", { name: /^Actions for / })).toHaveCount(0);
  // The month calendar for a habit is read-only too.
  await card.getByRole("button", { name: /^Show calendar for / }).click();
  await expect(page.locator("#main")).toContainText("History for this habit (read-only demo)");
  await expect(page.locator("#main")).not.toContainText("Click any past day to correct it");
  const month = page.getByRole("button", { name: /^[A-Z][a-z]+ \d+: (done|not done)$/ });
  await expect(month.first()).toBeVisible();
  for (const b of (await month.all()).slice(0, 10)) await expect(b).toBeDisabled();

  // Projects: details and tasks readable, no project actions or add-task button.
  const project = before.projects[0];
  await page.goto(`/projects/${project.id}`);
  await expect(page.locator("#main")).toContainText(project.name);
  await expect(page.getByRole("button", { name: "Project actions" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Task", exact: true })).toHaveCount(0);

  // Task dialog: labels shown as labels only; no label editor and no new-category button.
  const labelled = before.tasks.find((t) => (t as { labelIds?: string[] }).labelIds?.length) ?? before.tasks[0];
  await page.goto(`/tasks?task=${labelled.id}`);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Read-only");
  await expect(dialog.getByRole("button", { name: /^(Edit|Add label)$/ })).toHaveCount(0);
  await dialog.getByRole("button", { name: "More options" }).click();
  await expect(dialog.getByRole("button", { name: "New category" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Calendar: no drag grips on unscheduled tasks.
  await page.goto("/calendar");
  await expect(page.locator("#main")).toContainText("Not yet scheduled (read-only demo)");
  await expect(page.locator("#main .lucide-grip-vertical")).toHaveCount(0);

  // Goals: progress and milestones readable; nothing to tick, add, remove or mark achieved.
  await page.getByRole("button", { name: /account menu/ }).click();
  await page.getByRole("menuitem", { name: "Switch demo account" }).click();
  await page.getByRole("button", { name: /Open the demo as Aisha Khan/ }).click();
  await expect(page.getByTestId("read-only-banner")).toBeVisible();
  await page.goto("/goals");
  const goal = page.getByTestId("goal-card").first();
  await expect(goal).toContainText("Graduate with first-class honours");
  const ticks = goal.getByRole("checkbox");
  await expect(ticks).toHaveCount(4);
  for (const t of await ticks.all()) await expect(t).toBeDisabled();
  await expect(goal.getByRole("button", { name: /^Actions for / })).toHaveCount(0);
  await expect(goal.getByRole("button", { name: /^Remove / })).toHaveCount(0);
  await expect(goal.getByLabel(/^Add milestone to/)).toHaveCount(0);
  await expect(goal.getByRole("button", { name: /Suggest steps|Mark achieved/ })).toHaveCount(0);

  // Nothing claimed success anywhere, and Ben's account is exactly as it was.
  await expect(page.locator("[data-sonner-toast][data-type=success]")).toHaveCount(0);
  const client2 = createClient({ url: DB });
  const unread = (await client2.execute({ sql: "SELECT count(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL", args: [benId] })).rows[0] as unknown as { n: number };
  client2.close();
  expect(Number(unread.n)).toBe(1);
});

test("a demo account can't drag on the board or calendar, apply the planner, or save focus sessions", async ({ page }) => {
  test.setTimeout(150000);
  await openDemo(page, "Ben Carter");
  const before = await snapshot(page);
  const statusOf = async (id: string) => ((await snapshot(page)).tasks.find((t) => t.id === id) as { status?: string; dueAt?: string | null } | undefined);

  // Board: cards open but don't pick up, and a real drag moves nothing.
  await page.goto("/board");
  const todoCard = page.getByTestId("column-todo").getByTestId("kanban-card").first();
  await expect(todoCard).toHaveAttribute("data-draggable", "false");
  await expect(todoCard).not.toHaveAttribute("aria-roledescription", /Draggable/);
  await expect(todoCard).toHaveCSS("cursor", "pointer");
  const cardTitle = (await todoCard.innerText()).split(/\r?\n/)[0].trim();
  const cardTask = before.tasks.find((t) => t.title === cardTitle)!;
  await drag(page, await centre(todoCard), await centre(page.getByTestId("column-in_review")));
  await expect(page.getByTestId("column-in_review").getByText(cardTitle, { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("column-todo").getByText(cardTitle, { exact: true })).toBeVisible();
  expect((await statusOf(cardTask.id))?.status).toBe((cardTask as { status?: string }).status);
  await todoCard.click();
  await expect(page.getByRole("dialog")).toContainText("Read-only");
  await page.keyboard.press("Escape");

  // Calendar: chips open but don't pick up; a drag to another day changes nothing; no resize handles.
  await page.goto("/calendar");
  const chip = page.getByTestId("calendar-chip").first();
  await expect(chip).toHaveAttribute("data-draggable", "false");
  await expect(chip).toHaveCSS("cursor", "pointer");
  // The chip's last span is the title (a time may come first).
  const chipTitle = (await chip.locator("span").last().innerText()).trim();
  const chipTask = before.tasks.find((t) => t.title === chipTitle)!;
  expect(chipTask, chipTitle).toBeTruthy();
  const targetDay = page.locator("[data-testid^=day-]").nth(20);
  await drag(page, await centre(chip), await centre(targetDay));
  expect((await statusOf(chipTask.id))?.dueAt).toBe((chipTask as { dueAt?: string | null }).dueAt);
  await page.getByRole("tab", { name: "Week", exact: true }).click();
  await expect(page.getByTestId("calendar-resize")).toHaveCount(0);
  const block = page.getByTestId("calendar-block").first();
  if (await block.count()) await expect(block).toHaveAttribute("data-draggable", "false");
  await expect(page.locator("#main .lucide-grip-vertical")).toHaveCount(0);

  // Day Planner: the suggested plan is shown as a preview; nothing to apply or move.
  await page.goto("/planner");
  await expect(page.locator("#main")).toContainText("shown as a preview");
  await expect(page.getByRole("button", { name: /^Apply/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Move to (today|tomorrow)/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Next day/ })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: /^Include / })).toHaveCount(0);
  // The badge belongs to suggestions; rows that are only fixed appointments (a lock icon) have none,
  // which depends on the time of day the test runs.
  const suggested = page.getByTestId("plan-slots").locator("li").filter({ hasNot: page.locator(".lucide-lock") });
  if (await suggested.count()) await expect(page.getByTestId("plan-preview")).toHaveText("Preview only");
  else await expect(page.getByTestId("plan-preview")).toHaveCount(0);
  if (await page.getByTestId("overdue-banner").count()) await expect(page.getByTestId("overdue-banner")).toContainText("can't be moved in this read-only demo");

  // Focus: the timer still runs, and the page says sessions aren't saved.
  await page.goto("/focus");
  await expect(page.getByTestId("focus-read-only")).toContainText("doesn't save focus sessions");
  await page.getByRole("button", { name: /^Start/ }).first().click();
  await expect(page.getByRole("button", { name: /^Pause/ }).first()).toBeVisible();
  await page.getByRole("button", { name: /^Pause/ }).first().click();

  // Nothing claimed success, nothing was queued on the device, and the account is unchanged.
  await expect(page.locator("[data-sonner-toast][data-type=success]")).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("taskflow:queue:v1") ?? "[]").length)).toBe(0);
  const after = await snapshot(page);
  const key = (d: typeof before) => JSON.stringify({ tasks: d.tasks.map((t) => [t.id, (t as { status?: string }).status, (t as { dueAt?: string }).dueAt, (t as { startAt?: string }).startAt]).sort(), focus: d.focusSessions.length });
  expect(key(after)).toBe(key(before));
});

test("a demo account can't tick dashboard habits, sort the inbox, or run assistant changes", async ({ page }) => {
  test.setTimeout(120000);
  await openDemo(page, "Elena Rossi");
  const before = await snapshot(page);
  const queued = () => page.evaluate(() => JSON.parse(localStorage.getItem("taskflow:queue:v1") ?? "[]").length);

  // Dashboard: today's habits are shown, but their rows are disabled and clicking changes nothing.
  await page.goto("/");
  const habitRows = page.locator("#main li button[aria-pressed]");
  await expect(habitRows.first()).toBeVisible();
  for (const row of await habitRows.all()) await expect(row).toBeDisabled();
  await habitRows.first().click({ force: true });
  expect(await queued()).toBe(0);

  // Inbox: tasks listed, but no "Mark as sorted".
  await openDemo(page, "Ben Carter");
  await page.goto("/inbox");
  await expect(page.getByTestId("task-row").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Mark .* as sorted$/ })).toHaveCount(0);

  // Assistant: answers, but offers no change it could not save; navigation suggestions remain.
  await page.goto("/assistant");
  await page.getByLabel("Message the assistant").fill("add buy milk tomorrow");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator("#main")).toContainText("buy milk");
  await expect(page.getByRole("button", { name: "Add this task" })).toHaveCount(0);
  await page.getByLabel("Message the assistant").fill("break down launch the website");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("button", { name: /Add steps as tasks|Create goal with milestones/ })).toHaveCount(0);

  expect(await queued()).toBe(0);
  await expect(page.locator("[data-sonner-toast][data-type=success]")).toHaveCount(0);
  const ben = await snapshot(page);
  expect(ben.tasks.map((t) => t.title)).not.toContain("buy milk");
  void before;
});

test("an ordinary account still ticks dashboard habits, sorts the inbox and runs assistant changes", async ({ page }) => {
  test.setTimeout(120000);
  await registerUser(page);
  await page.goto("/habits");
  await page.getByRole("button", { name: "Create your first habit" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Stretch");
  await page.getByRole("dialog").getByRole("button", { name: "Create habit" }).click();
  await synced(page);

  await page.goto("/");
  const habit = page.locator("#main li button[aria-pressed]").filter({ hasText: "Stretch" });
  await expect(habit).toBeEnabled();
  await habit.click();
  await expect(habit).toHaveAttribute("aria-pressed", "true");

  await page.goto("/inbox");
  await page.getByLabel("Describe your task").fill("Sort me");
  await page.getByLabel("Describe your task").press("Enter");
  const sort = page.getByRole("button", { name: "Mark Sort me as sorted" });
  await expect(sort).toBeVisible();
  await sort.click();
  await expect(page.getByTestId("task-row").filter({ hasText: "Sort me" })).toHaveCount(0);

  await page.goto("/assistant");
  await page.getByLabel("Message the assistant").fill("add buy milk tomorrow");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: "Add this task" }).click();
  await synced(page);
  const data = await snapshot(page);
  expect(data.tasks.map((t) => t.title)).toContain("buy milk");
});

test("closing a task dialog returns keyboard focus to what opened it", async ({ page }) => {
  test.setTimeout(120000);
  // An ordinary account: open from a task's title with the keyboard.
  await registerUser(page);
  await page.goto("/tasks");
  await page.getByRole("button", { name: "New task" }).first().click();
  await page.getByRole("dialog").getByLabel("Describe your task").fill("Focus target");
  await page.getByRole("dialog").getByRole("button", { name: "Save task" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const title = page.getByTestId("task-row").filter({ hasText: "Focus target" }).getByRole("button", { name: "Focus target", exact: true });

  // Escape.
  await title.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // Focus stays trapped inside while it is open.
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest("[role=dialog]"))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(title).toBeFocused();

  // The close button.
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).first().click();
  await expect(dialog).toBeHidden();
  await expect(title).toBeFocused();

  // If what opened it is gone (the task was deleted), focus lands on the main content, not the page.
  await title.focus();
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("dialog", { name: "Delete this task?" }).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("#main")).toBeFocused();

  // A demo account: open a Board card from its title with the keyboard, close with Escape.
  await openDemo(page, "Ben Carter");
  await page.goto("/board");
  const cardTitle = page.getByTestId("kanban-card").first().getByRole("button").last();
  await cardTitle.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("Read-only");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(cardTitle).toBeFocused();
});
