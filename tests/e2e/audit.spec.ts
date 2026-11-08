import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { centre, drag, quickAdd, registerUser, synced } from "./helpers";

const ROUTES = ["/", "/inbox", "/tasks", "/calendar", "/board", "/projects", "/planner", "/habits", "/focus", "/goals", "/analytics", "/assistant", "/notifications", "/settings"];

const send = (page: Page, commands: unknown[]) =>
  page.evaluate(async (c) => {
    const r = await fetch("/api/commands", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ commands: c }) });
    return r.json();
  }, commands);
const data = (page: Page) => page.evaluate(() => fetch("/api/data").then((r) => r.json()));

test.describe("editing safety", () => {
  test("text typed in the task dialog is kept when closing with Escape", async ({ page }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await quickAdd(page, "Escape test");
    await page.getByTestId("task-row").filter({ hasText: "Escape test" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Description").fill("Important notes");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await synced(page);
    await expect.poll(async () => (await data(page)).tasks[0].description).toBe("Important notes");
  });

  test("clearing a title does not leave it blank", async ({ page }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await quickAdd(page, "Keep my name");
    await page.getByTestId("task-row").filter({ hasText: "Keep my name" }).click();
    const title = page.getByRole("dialog").getByLabel("Task title");
    await title.fill("");
    await title.blur();
    await expect(title).toHaveValue("Keep my name");
  });

  test("cancelling a delete does not open the task or freeze the page", async ({ page }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await quickAdd(page, "Do not delete");
    const row = page.getByTestId("task-row").filter({ hasText: "Do not delete" });
    await row.getByRole("button", { name: /Actions for/ }).click({ force: true });
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => getComputedStyle(document.body).pointerEvents)).not.toBe("none");
    await page.getByRole("link", { name: "Board", exact: true }).first().click();
    await expect(page).toHaveURL(/board/);
  });

  test("an over-long title is explained rather than accepted and lost", async ({ page }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await page.getByRole("button", { name: "New task" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Describe your task").fill("x".repeat(600));
    await expect(dialog.getByText(/up to 500 characters/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Save task" })).toBeDisabled();
  });

  test("one invalid change never discards other queued changes", async ({ page }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await quickAdd(page, "Marker");
    await synced(page);
    await page.waitForTimeout(500); // let the snapshot reach IndexedDB
    // A queue as an older version or a corrupted device might have left it.
    const now = new Date().toISOString();
    const mk = (title: string) => ({ type: "task.create", data: { id: crypto.randomUUID(), title, createdAt: now } });
    await page.addInitScript((q) => {
      if (sessionStorage.getItem("injected")) return;
      sessionStorage.setItem("injected", "1");
      localStorage.setItem("taskflow:queue:v1", JSON.stringify(q));
    }, [mk("Good one"), { type: "task.create", data: { id: crypto.randomUUID(), title: "x".repeat(600), createdAt: now } }, mk("Good two")]);
    await page.reload();
    await expect.poll(async () => (await data(page)).tasks.map((t: { title: string }) => t.title).sort()).toEqual(["Good one", "Good two", "Marker"]);
  });
});

test.describe("modules working together", () => {
  test("a task added directly to Completed counts as completed", async ({ page }) => {
    await registerUser(page);
    await page.goto("/board");
    await page.getByRole("button", { name: "Add task to Completed" }).click();
    await page.getByRole("dialog").getByLabel("Describe your task").fill("Already done");
    await page.getByRole("dialog").getByRole("button", { name: "Save task" }).click();
    await synced(page);
    const t = (await data(page)).tasks[0];
    expect(t.status).toBe("done");
    expect(t.completedAt).toBeTruthy();
  });

  test("dragging a card down one place in its column reorders it", async ({ page }) => {
    await registerUser(page);
    await page.goto("/board");
    for (const t of ["First", "Second", "Third"]) await quickAdd(page, t);
    await synced(page);
    const cards = page.getByTestId("column-todo").getByTestId("kanban-card");
    await expect(cards).toHaveCount(3);
    const before = await cards.allTextContents();
    const a = await cards.nth(0).boundingBox();
    const b = await cards.nth(1).boundingBox();
    await drag(page, { x: a!.x + 60, y: a!.y + a!.height / 2 }, { x: b!.x + 60, y: b!.y + b!.height - 2 });
    await synced(page);
    await page.reload();
    const after = await page.getByTestId("column-todo").getByTestId("kanban-card").allTextContents();
    expect(after[0]).toBe(before[1]);
    expect(after[1]).toBe(before[0]);
  });

  test("changing the focus length updates an idle timer", async ({ page }) => {
    await registerUser(page);
    await page.goto("/focus");
    await expect(page.getByTestId("timer-display")).toHaveText("25:00");
    await page.goto("/settings");
    await page.getByLabel("Focus session (minutes)").fill("50");
    await page.getByLabel("Focus session (minutes)").blur();
    await synced(page);
    await page.getByRole("link", { name: "Focus" }).first().click();
    await expect(page.getByTestId("timer-display")).toHaveText("50:00");
  });

  test("a task keeps every module consistent through its life", async ({ page }) => {
    await registerUser(page);
    const at = new Date().toISOString();
    const projectId = crypto.randomUUID();
    const goalId = crypto.randomUUID();
    const today = await page.evaluate(() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    });
    await send(page, [
      { type: "project.create", data: { id: projectId, name: "Linked", createdAt: at } },
      { type: "goal.create", data: { id: goalId, title: "Ship", projectIds: [projectId], createdAt: at } },
      { type: "task.create", data: { id: crypto.randomUUID(), title: "Cross module", projectId, priority: 3, dueAt: `${today}T00:00:00.000Z`, createdAt: at } },
    ]);
    await page.goto("/board");
    const card = page.getByTestId("kanban-card").filter({ hasText: "Cross module" });
    await drag(page, await centre(card), await centre(page.getByTestId("column-done")));
    await expect(page.getByTestId("column-done").getByTestId("kanban-card")).toContainText("Cross module");
    await synced(page);

    await page.goto("/goals");
    await expect(page.getByTestId("goal-card")).toContainText("100%");
    await page.goto("/projects");
    await expect(page.getByTestId("project-card")).toContainText("1 of 1 done");
    await page.goto("/analytics");
    await expect(page.getByRole("listitem", { name: "Linked: 100%" })).toBeVisible();
    await expect(page.getByText("1d", { exact: true })).toBeVisible();
    await page.goto("/calendar");
    await expect(page.getByTestId(`day-${today}`).getByTestId("calendar-chip")).toContainText("Cross module");
    await page.goto("/");
    await expect(page.getByText("Completed Cross module")).toBeVisible();
  });
});

test.describe("keyboard access", () => {
  test("tasks can be opened from the keyboard on list, board and calendar", async ({ page }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await quickAdd(page, "Keyboard task today");
    await synced(page);
    await page.getByRole("button", { name: "Keyboard task" }).first().focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog").getByLabel("Task title")).toBeVisible();
    await page.keyboard.press("Escape");

    await page.goto("/board");
    await page.getByTestId("kanban-card").getByRole("button", { name: "Keyboard task" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog").getByLabel("Task title")).toBeVisible();
    await page.keyboard.press("Escape");

    await page.goto("/calendar");
    await page.getByTestId("calendar-chip").first().focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog").getByLabel("Task title")).toBeVisible();
  });

  test("keyboard users can skip straight to the content", async ({ page }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await page.locator("#main h1").waitFor(); // the shell renders once data has loaded
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main")).toBeFocused();
  });
});

test.describe("security", () => {
  test("a crafted sign-in link cannot redirect to another site", async ({ page }) => {
    const { email, password } = await registerUser(page);
    await page.context().clearCookies();
    const attempts: string[] = [];
    page.on("request", (r) => {
      if (r.isNavigationRequest()) attempts.push(new URL(r.url()).host);
    });
    await page.goto("/login?next=" + encodeURIComponent("/\t/evil.example/"));
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Test");
    expect(attempts.every((h) => h.startsWith("localhost"))).toBe(true);
  });

  test("submitting before the page has loaded never puts a password in the address", async ({ browser, browserName }) => {
    test.skip(browserName !== "chromium", "One engine is enough for this");
    // With scripts off, the form behaves as it does during the moments before they load.
    const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL: "http://localhost:3100" });
    const page = await ctx.newPage();
    for (const [path, field] of [["/login", "Password"], ["/register", "Password"], ["/forgot", "New password"]] as const) {
      await page.goto(path);
      await page.getByLabel(field).fill("secret-password-1");
      await page.getByLabel(field).press("Enter");
      await page.waitForTimeout(400);
      expect(page.url(), path).not.toContain("secret-password-1");
    }
    await ctx.close();
  });

  test("an active session keeps extending the browser cookie", async ({ page, context }) => {
    await registerUser(page);
    const first = (await context.cookies()).find((c) => c.name === "tf_session")!;
    await page.waitForTimeout(1500);
    await page.goto("/tasks");
    await synced(page);
    const later = (await context.cookies()).find((c) => c.name === "tf_session")!;
    expect(later.value).toBe(first.value);
    expect(later.expires).toBeGreaterThan(first.expires);
  });

  test("an opaque origin is refused cleanly", async ({ page }) => {
    const res = await page.request.post("/api/auth/login", { headers: { origin: "null" }, data: { email: "a@b.test", password: "x" } });
    expect(res.status()).toBe(403);
  });

  test("resetting a password signs out every other device", async ({ page, browser }) => {
    const { email, recoveryKey } = await registerUser(page);
    const other = await browser.newContext();
    const res = await other.request.post("http://localhost:3100/api/auth/recover", { data: { email, recoveryKey, password: "another-password-1" } });
    expect(res.ok()).toBe(true);
    expect((await page.request.get("/api/data")).status()).toBe(401);
    await other.close();
  });

  test("backup import cannot store malformed settings", async ({ page }) => {
    await registerUser(page);
    const backup = await (await page.request.get("/api/backup")).json();
    backup.data.settings = { theme: "<script>", timezone: 42, pomodoroWork: "lots" };
    const res = await page.request.post("/api/backup?mode=replace", { data: backup });
    expect(res.status()).toBeLessThan(500);
    const settings = (await data(page)).user.settings;
    expect(settings.theme).not.toBe("<script>");
    expect(settings.pomodoroWork).toBe(25);
  });

  test("every data endpoint refuses anonymous access", async ({ browser }) => {
    const ctx = await browser.newContext();
    for (const [method, url] of [["get", "/api/data"], ["post", "/api/commands"], ["get", "/api/backup"], ["post", "/api/backup"], ["post", "/api/auth/change-password"], ["post", "/api/auth/delete-account"]] as const) {
      const res = await ctx.request[method]("http://localhost:3100" + url, method === "post" ? { data: { commands: [{ type: "notification.clear", at: new Date().toISOString() }], currentPassword: "x", newPassword: "abcdefgh1", password: "x" } } : undefined);
      expect(res.status(), url).toBe(401);
    }
    await ctx.close();
  });
});

test.describe("offline", () => {
  test("every screen opens offline after signing out and back in", async ({ page, context }) => {
    const { email, password } = await registerUser(page);
    const projectId = crypto.randomUUID();
    await send(page, [{ type: "project.create", data: { id: projectId, name: "Offline project", createdAt: new Date().toISOString() } }]);
    await page.goto("/tasks");
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15000 }).toBe(true);

    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/login/);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Test");
    await synced(page);
    await expect.poll(() => page.evaluate(async () => (await (await caches.open("tf-pages-v2")).keys()).length), { timeout: 20000 }).toBeGreaterThan(14);

    await context.setOffline(true);
    for (const r of ROUTES) {
      await page.goto(r);
      await expect(page.locator("#main"), `${r} offline`).toBeVisible({ timeout: 10000 });
      expect(new URL(page.url()).pathname).toBe(r);
    }
    await page.goto(`/projects/${projectId}`);
    await expect(page.getByRole("heading", { name: "Offline project" })).toBeVisible({ timeout: 10000 });
    await context.setOffline(false);
  });

  test("signing out leaves nothing readable on the device", async ({ page }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await quickAdd(page, "Private thing");
    await synced(page);
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/login/);
    const leftovers = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((res, rej) => {
        const r = indexedDB.open("keyval-store");
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      const keys = await new Promise<IDBValidKey[]>((res) => {
        const q = db.transaction("keyval").objectStore("keyval").getAllKeys();
        q.onsuccess = () => res(q.result);
      });
      return { keys, ls: Object.keys(localStorage).filter((k) => k.startsWith("taskflow:")) };
    });
    expect(leftovers.keys).toEqual([]);
    expect(leftovers.ls).toEqual([]);
  });

  test("a stored queue from the same user survives session expiry", async ({ page, context }) => {
    const { email, password } = await registerUser(page);
    await page.goto("/tasks");
    await synced(page);
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await quickAdd(page, "Queued before expiry");
    await context.clearCookies();
    await context.setOffline(false);
    // Reconnecting may send the app to sign-in by itself, racing this navigation; settle first.
    await page.goto("/login").catch(() => {});
    await page.waitForURL("**/login**");
    await page.waitForTimeout(800);
    await page.goto("/login").catch(() => {});
    await expect(page.getByLabel("Email")).toBeVisible();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Test");
    await synced(page);
    expect((await data(page)).tasks.map((t: { title: string }) => t.title)).toContain("Queued before expiry");
  });
});

test.describe("installability", () => {
  test("Chromium reports no installability errors", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "CDP is Chromium only");
    await registerUser(page);
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15000 }).toBe(true);
    const cdp = await page.context().newCDPSession(page);
    const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
    expect(installabilityErrors).toEqual([]);
  });
});

test.describe("accessibility", () => {
  for (const theme of ["dark", "light"] as const) {
    test(`no serious axe violations in ${theme} mode`, async ({ page }) => {
      test.setTimeout(120000);
      await registerUser(page);
      await send(page, [
        { type: "settings.update", settings: { theme } },
        { type: "task.create", data: { id: crypto.randomUUID(), title: "Sample task", priority: 3, dueAt: new Date(Date.now() - 86400000).toISOString(), timed: true, createdAt: new Date().toISOString() } },
        { type: "habit.create", data: { id: crypto.randomUUID(), name: "Sample habit", createdAt: new Date().toISOString() } },
        { type: "goal.create", data: { id: crypto.randomUUID(), title: "Sample goal", createdAt: new Date().toISOString() } },
        { type: "project.create", data: { id: crypto.randomUUID(), name: "Sample project", createdAt: new Date().toISOString() } },
      ]);
      const problems: string[] = [];
      for (const r of ["/login", ...ROUTES]) {
        if (r === "/login") continue;
        await page.goto(r);
        await page.locator("#main h1").first().waitFor();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await page.waitForTimeout(250);
        const { violations } = await new AxeBuilder({ page }).include("body").exclude("[data-sonner-toaster]").analyze();
        for (const v of violations.filter((x) => x.impact === "serious" || x.impact === "critical")) {
          problems.push(`${r} [${v.impact}] ${v.id} x${v.nodes.length}: ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`);
        }
      }
      expect(problems).toEqual([]);
    });
  }

  test("dialogs pass axe and trap focus", async ({ page }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await quickAdd(page, "Dialog check");
    await page.getByTestId("task-row").filter({ hasText: "Dialog check" }).click();
    await page.getByRole("dialog").getByLabel("Task title").waitFor();
    const { violations } = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
    expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0].target}`)).toEqual([]);
    for (let i = 0; i < 40; i++) await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  });
});

test("crawler: clicking every control on every screen raises no errors", async ({ page }) => {
  test.setTimeout(400000);
  await registerUser(page);
  const now = new Date().toISOString();
  const pid = crypto.randomUUID();
  const hid = crypto.randomUUID();
  const gid = crypto.randomUUID();
  await send(page, [
    { type: "project.create", data: { id: pid, name: "Crawl project", createdAt: now } },
    { type: "label.create", data: { id: crypto.randomUUID(), name: "crawl", color: "#60a5fa" } },
    { type: "category.create", data: { id: crypto.randomUUID(), name: "cat", color: "#60a5fa" } },
    { type: "habit.create", data: { id: hid, name: "Crawl habit", createdAt: now } },
    { type: "goal.create", data: { id: gid, title: "Crawl goal", projectIds: [pid], createdAt: now } },
    { type: "milestone.create", data: { id: crypto.randomUUID(), goalId: gid, title: "Crawl milestone" } },
    ...[0, 1, 2, 3].map((i) => ({ type: "task.create", data: { id: crypto.randomUUID(), title: `Crawl task ${i}`, projectId: pid, priority: i, dueAt: new Date(Date.now() + (i - 1) * 86400000).toISOString(), timed: true, createdAt: now } })),
  ]);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror @${page.url()}: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/status of 4\d\d/.test(m.text())) errors.push(`console @${page.url()}: ${m.text()}`);
  });
  const SKIP = /sign out|account menu|delete account|download backup|import or restore|generate|^change/i;
  const log: string[] = [];
  for (const route of [...ROUTES, `/projects/${pid}`]) {
    await page.goto(route);
    await page.locator("#main").waitFor();
    await page.waitForTimeout(300);
    const count = await page.locator("#main button:visible, #main [role=tab]:visible, #main [role=combobox]:visible, #main [role=switch]:visible, #main [role=checkbox]:visible").count();
    log.push(`${route}: ${count}`);
    for (let i = 0; i < Math.min(count, 60); i++) {
      if (new URL(page.url()).pathname !== new URL(route, page.url()).pathname) await page.goto(route);
      const el = page.locator("#main button:visible, #main [role=tab]:visible, #main [role=combobox]:visible, #main [role=switch]:visible, #main [role=checkbox]:visible").nth(i);
      if (!(await el.count())) continue;
      const name = ((await el.getAttribute("aria-label")) ?? (await el.textContent()) ?? "").trim();
      if (SKIP.test(name) || !(await el.isEnabled().catch(() => false))) continue;
      await el.click({ timeout: 1500, force: true }).catch(() => {});
      await page.waitForTimeout(40);
      const items = page.getByRole("menuitem");
      if (await items.count().catch(() => 0)) {
        const labels = await items.allTextContents();
        await page.keyboard.press("Escape");
        log.push(`  menu "${name}": ${labels.join(", ")}`);
      }
      for (let k = 0; k < 3; k++) await page.keyboard.press("Escape");
      await page.waitForTimeout(20);
      const stuck = await page.evaluate(() => getComputedStyle(document.body).pointerEvents);
      if (stuck === "none" && !(await page.getByRole("dialog").count())) errors.push(`pointer-events stuck after "${name}" on ${route}`);
    }
  }
  console.log(log.join("\n"));
  expect([...new Set(errors)]).toEqual([]);
});
