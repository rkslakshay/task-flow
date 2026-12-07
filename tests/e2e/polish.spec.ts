import { expect, test, type Page } from "@playwright/test";
import { centre, quickAdd, registerUser, synced } from "./helpers";

/** The release-polish features. Runs on Chromium, Firefox and WebKit. */

const data = (page: Page) => page.evaluate(() => fetch("/api/data").then((r) => r.json()));
const send = (page: Page, commands: unknown[]) =>
  page.evaluate((c) => fetch("/api/commands", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ commands: c }) }).then((r) => r.json()), commands);
const now = () => new Date().toISOString();
const localDay = (page: Page, offset = 0) =>
  page.evaluate((o) => {
    const d = new Date(Date.now() + o * 86400000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }, offset);

test("deleting a task can be undone, with its subtasks, labels and checklist", async ({ page }) => {
  await registerUser(page);
  const parent = crypto.randomUUID();
  const label = crypto.randomUUID();
  await send(page, [
    { type: "label.create", data: { id: label, name: "keep", color: "#60a5fa" } },
    { type: "task.create", data: { id: parent, title: "Precious", priority: 3, labelIds: [label], checklist: [{ id: crypto.randomUUID(), text: "step", done: true }], createdAt: now() } },
    { type: "task.create", data: { id: crypto.randomUUID(), title: "Precious child", parentId: parent, createdAt: now() } },
  ]);
  await page.goto("/tasks");
  const row = page.getByTestId("task-row").filter({ hasText: "Precious" });
  await row.getByRole("button", { name: /Actions for/ }).click({ force: true });
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(row).toHaveCount(0);
  await synced(page);
  expect((await data(page)).tasks).toHaveLength(0);

  await page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("task-row").filter({ hasText: "Precious" })).toBeVisible();
  await synced(page);
  const tasks = (await data(page)).tasks;
  const restored = tasks.find((t: { id: string }) => t.id === parent);
  expect(restored).toMatchObject({ title: "Precious", priority: 3, labelIds: [label] });
  expect(restored.checklist).toMatchObject([{ text: "step", done: true }]);
  expect(tasks.find((t: { title: string }) => t.title === "Precious child")?.parentId).toBe(parent);
});

test("saved views: save, switch, persist, open from the palette, delete", async ({ page }) => {
  await registerUser(page);
  await page.goto("/tasks");
  await quickAdd(page, "Fire drill urgent");
  await quickAdd(page, "Water plants");
  const rows = page.getByTestId("task-row");
  await expect(rows).toHaveCount(2);

  await page.getByRole("button", { name: "Filter" }).click();
  await page.getByRole("button", { name: "Urgent", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(rows).toHaveCount(1);
  await page.getByRole("button", { name: "Save view" }).click();
  await page.getByLabel("View name").fill("Fires");
  await page.getByLabel("View name").press("Enter");
  const views = page.getByRole("group", { name: "Saved views" });
  await expect(views.getByRole("button", { name: "Fires", exact: true })).toHaveAttribute("aria-pressed", "true");

  await views.getByRole("button", { name: "All open" }).click();
  await expect(rows).toHaveCount(2);
  await synced(page);
  await page.reload();
  await page.getByRole("group", { name: "Saved views" }).getByRole("button", { name: "Fires", exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Fire drill");

  // From another screen, the palette opens the view.
  await page.goto("/");
  await page.locator("#main h1").waitFor();
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder(/Search tasks, projects/).fill("fires");
  await page.getByRole("option", { name: "Fires" }).click();
  await expect(page).toHaveURL(/\/tasks\?view=/);
  await expect(page.getByTestId("task-row")).toHaveCount(1);
  await expect(page.getByRole("group", { name: "Saved views" }).getByRole("button", { name: "Fires", exact: true })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Delete view Fires" }).click();
  await synced(page);
  expect((await data(page)).user.settings.savedViews).toEqual([]);
});

// Regression: on a slow device, React may restart the first render of the task list before it
// commits, and the URL changes only on commit. The view picked in the palette used to be consumed
// by the discarded render, so the list showed "All open" while the URL named the view. Slowing
// the CPU (Chromium only, through DevTools) made that happen in about half of the openings.
test("a saved view opened from the palette is applied on a slow device", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "CPU throttling is a Chromium DevTools feature");
  test.setTimeout(150000);
  await registerUser(page);
  await page.goto("/tasks");
  await quickAdd(page, "Fire drill urgent");
  await quickAdd(page, "Water plants");
  const rows = page.getByTestId("task-row");
  await expect(rows).toHaveCount(2);
  await page.getByRole("button", { name: "Filter" }).click();
  await page.getByRole("button", { name: "Urgent", exact: true }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Save view" }).click();
  await page.getByLabel("View name").fill("Fires");
  await page.getByLabel("View name").press("Enter");
  await synced(page);

  const cdp = await page.context().newCDPSession(page);
  for (let attempt = 1; attempt <= 5; attempt++) {
    await page.goto("/");
    await page.locator("#main h1").waitFor();
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    await page.keyboard.press("Control+k");
    await page.getByPlaceholder(/Search tasks, projects/).fill("fires");
    await page.getByRole("option", { name: "Fires" }).click();
    await expect(page, `attempt ${attempt}: URL`).toHaveURL(/\/tasks\?view=/, { timeout: 20000 });
    const views = page.getByRole("group", { name: "Saved views" });
    await expect(views.getByRole("button", { name: "Fires", exact: true }), `attempt ${attempt}: view selected`).toHaveAttribute("aria-pressed", "true", { timeout: 20000 });
    await expect(rows, `attempt ${attempt}: list filtered`).toHaveCount(1, { timeout: 20000 });
    await expect(rows).toContainText("Fire drill");
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  }
});

test("overdue tasks move together, keep their times, and can be put back", async ({ page }) => {
  await registerUser(page);
  const yesterday = await localDay(page, -1);
  const lastWeek = await localDay(page, -7);
  const today = await localDay(page, 0);
  // One time still ahead today and one already gone, whatever time the test runs
  // (except in the minutes either side of midnight).
  const lateEvening = await page.evaluate((d) => new Date(`${d}T23:58:00`).toISOString(), yesterday);
  const earlyMorning = await page.evaluate((d) => new Date(`${d}T00:01:00`).toISOString(), yesterday);
  await send(page, [
    { type: "task.create", data: { id: crypto.randomUUID(), title: "Late evening", dueAt: lateEvening, timed: true, createdAt: now() } },
    { type: "task.create", data: { id: crypto.randomUUID(), title: "Late early", dueAt: earlyMorning, timed: true, createdAt: now() } },
    { type: "task.create", data: { id: crypto.randomUUID(), title: "Late all-day", startAt: `${lastWeek}T00:00:00.000Z`, dueAt: `${yesterday}T00:00:00.000Z`, createdAt: now() } },
  ]);
  const before = (await data(page)).tasks;
  await page.goto("/planner");
  await expect(page.getByTestId("overdue-banner")).toContainText("3 overdue tasks");
  await page.getByTestId("overdue-banner").getByRole("button", { name: "Move to today" }).click();
  // Nothing is left overdue: that is the point of the button.
  await expect(page.getByTestId("overdue-banner")).toHaveCount(0);
  await synced(page);
  const moved = (await data(page)).tasks;
  const evening = moved.find((t: { title: string }) => t.title === "Late evening");
  const early = moved.find((t: { title: string }) => t.title === "Late early");
  const allDay = moved.find((t: { title: string }) => t.title === "Late all-day");
  // A time still ahead today is kept...
  expect(evening.timed).toBe(true);
  expect(await page.evaluate((iso) => { const d = new Date(iso); return [d.getHours(), d.getMinutes()]; }, evening.dueAt)).toEqual([23, 58]);
  // ...one already gone becomes "due today" without a time.
  expect(early).toMatchObject({ timed: false, dueAt: `${today}T00:00:00.000Z` });
  expect(allDay.dueAt).toBe(`${today}T00:00:00.000Z`);
  // The start-to-due gap of six days is kept.
  expect(allDay.startAt).toBe(`${await localDay(page, -6)}T00:00:00.000Z`);

  await page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo" }).click();
  await synced(page);
  const back = (await data(page)).tasks;
  for (const t of before) expect(back.find((x: { id: string }) => x.id === t.id)).toMatchObject({ dueAt: t.dueAt, startAt: t.startAt, timed: t.timed });
});

test("labels and categories can be renamed and recoloured without losing assignments", async ({ page }) => {
  await registerUser(page);
  const label = crypto.randomUUID();
  await send(page, [
    { type: "label.create", data: { id: label, name: "old name", color: "#60a5fa" } },
    { type: "task.create", data: { id: crypto.randomUUID(), title: "Tagged", labelIds: [label], createdAt: now() } },
  ]);
  await page.goto("/settings");
  const rename = page.getByLabel("Rename old name");
  await expect(page.getByText("1 task", { exact: true })).toBeVisible();
  await rename.fill("new name");
  await rename.blur();
  await page.getByRole("button", { name: "Colour of new name" }).click();
  await page.getByRole("button", { name: "Color #b0646f" }).last().click();
  await page.keyboard.press("Escape");
  await synced(page);
  const d = await data(page);
  expect(d.labels[0]).toMatchObject({ id: label, name: "new name", color: "#b0646f" });
  expect(d.tasks[0].labelIds).toEqual([label]);

  // In use, so deleting asks first and says what happens.
  await page.getByRole("button", { name: "Delete new name" }).click();
  await expect(page.getByRole("dialog")).toContainText("removed from 1 task");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  expect((await data(page)).labels).toHaveLength(1);
});

test("task dialog keeps rare fields tucked away, and creates categories inline", async ({ page }) => {
  await registerUser(page);
  await page.goto("/tasks");
  await quickAdd(page, "Simple task");
  await page.getByTestId("task-row").click();
  const d = page.getByRole("dialog");
  const more = d.getByRole("button", { name: "More options" });
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(d.getByLabel("Estimate (min)")).toHaveCount(0);
  await more.click();
  await d.getByRole("button", { name: "New category" }).click();
  await page.getByLabel("New category name").fill("Errands");
  await page.getByRole("button", { name: "Create category" }).click();
  await expect(d.getByRole("combobox", { name: "Category" })).toContainText("Errands");
  await synced(page);
  const t = (await data(page)).tasks[0];
  expect(t.categoryId).toBe((await data(page)).categories[0].id);

  // With a field in use, it opens by itself and summarises when collapsed.
  await page.keyboard.press("Escape");
  await page.evaluate(() => localStorage.setItem("taskflow:dialog-more", "0"));
  await page.getByTestId("task-row").click();
  await expect(d.getByRole("button", { name: "More options" })).toHaveAttribute("aria-expanded", "true");
  await d.getByRole("button", { name: "More options" }).click();
  await expect(d.getByRole("button", { name: /More options/ })).toContainText("Errands");
});

test("calendar: drag a block's edge to change its length, plus keyboard controls", async ({ page }) => {
  await registerUser(page);
  const today = await localDay(page, 0);
  const start = await page.evaluate((d) => new Date(`${d}T10:00:00`).toISOString(), today);
  await send(page, [{ type: "task.create", data: { id: crypto.randomUUID(), title: "Resizable", startAt: start, timed: true, estimateMinutes: 30, createdAt: now() } }]);
  await page.goto("/calendar");
  await page.getByTestId("calendar-title").waitFor(); // shortcuts attach once the calendar has loaded
  await page.keyboard.press("d");
  await expect(page.getByRole("tab", { name: "Day" })).toHaveAttribute("aria-selected", "true");
  const handle = page.getByTestId("calendar-resize");
  await handle.scrollIntoViewIfNeeded();
  const from = await centre(handle);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + 30, { steps: 6 });
  await page.mouse.move(from.x, from.y + 52, { steps: 6 });
  await page.mouse.up();
  await synced(page);
  expect((await data(page)).tasks[0].estimateMinutes).toBe(90);

  await handle.focus();
  await page.keyboard.press("ArrowUp");
  await synced(page);
  expect((await data(page)).tasks[0].estimateMinutes).toBe(75);
  await expect(handle).toHaveAttribute("aria-valuetext", "1h 15m");

  const title = page.getByTestId("calendar-title");
  const initial = await title.textContent();
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("ArrowRight");
  await expect(title).not.toHaveText(initial!);
  await page.keyboard.press("t");
  await expect(title).toHaveText(initial!);
  await page.keyboard.press("m");
  await expect(page.getByRole("tab", { name: "Month" })).toHaveAttribute("aria-selected", "true");
});

test("task list keyboard: move, open, complete, delete with undo, search", async ({ page }) => {
  await registerUser(page);
  await page.goto("/tasks");
  for (const t of ["Alpha urgent", "Bravo high priority", "Charlie"]) await quickAdd(page, t);
  await synced(page);
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("j");
  await expect(page.locator('[data-testid="task-row"][data-active="true"]')).toContainText("Alpha");
  await page.keyboard.press("j");
  await expect(page.locator('[data-testid="task-row"][data-active="true"]')).toContainText("Bravo");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog").getByLabel("Task title")).toHaveValue("Bravo");
  await page.keyboard.press("Escape");
  await page.keyboard.press("x");
  await expect(page.getByTestId("task-row").filter({ hasText: "Bravo" })).toHaveCount(0);
  await page.keyboard.press("k");
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("task-row").filter({ hasText: "Alpha" })).toHaveCount(0);
  await page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo" }).first().click();
  await expect(page.getByTestId("task-row").filter({ hasText: "Alpha" })).toBeVisible();
  await page.keyboard.press("/");
  await expect(page.getByLabel("Search tasks")).toBeFocused();
  await synced(page);
  const d = await data(page);
  expect(d.tasks.find((t: { title: string }) => t.title === "Bravo").status).toBe("done");
  expect(d.tasks.find((t: { title: string }) => t.title === "Alpha")).toBeTruthy();
});

test("getting-started checklist ticks itself off and can be dismissed", async ({ page }) => {
  await registerUser(page);
  const card = page.getByTestId("get-started");
  await expect(card).toContainText("0 of 6 done");
  await card.getByRole("button", { name: "Try an example" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save task" }).click();
  await expect(card).toContainText("1 of 6 done");
  await expect(card.locator("li[data-done]")).toContainText("Create a task");

  // Planning the day: applying the Day Planner ticks "Plan your day".
  // Tomorrow, so the test does not depend on how much of today's working hours are left.
  await quickAdd(page, "Write the quarterly report, high priority");
  await card.getByRole("link", { name: "Open planner" }).click();
  await page.getByRole("tab", { name: "Tomorrow", exact: true }).click();
  await page.getByRole("button", { name: /^Apply/ }).click();
  await synced(page);
  await page.goto("/");
  await expect(card).toContainText("2 of 6 done");
  await expect(card.locator("li[data-done]")).toContainText(["Create a task", "Plan your day"]);

  await card.getByRole("button", { name: "Dismiss the getting-started checklist" }).click();
  await expect(card).toHaveCount(0);
  await synced(page);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("get-started")).toHaveCount(0);

  // It can be brought back from Settings.
  await page.goto("/settings");
  await page.getByRole("button", { name: "Show on dashboard" }).click();
  await page.goto("/");
  await expect(page.getByTestId("get-started")).toContainText("2 of 6 done");
});

test("sync: own changes avoid re-downloading everything; other devices catch up cheaply", async ({ page, browser }) => {
  const { email, password } = await registerUser(page);
  await page.goto("/tasks");
  await quickAdd(page, "Seed task");
  await synced(page);
  const sizes: number[] = [];
  page.on("response", async (r) => {
    if (r.url().includes("/api/data")) sizes.push((await r.body()).length);
  });
  await page.getByRole("checkbox", { name: /Complete Seed task/ }).click();
  await synced(page);
  await page.waitForTimeout(1500);
  expect(sizes.filter((s) => s > 2000)).toEqual([]);

  // A second device signed into the same account.
  const ctx = await browser.newContext({ baseURL: "http://localhost:3100" });
  const other = await ctx.newPage();
  await other.goto("/login");
  await other.getByLabel("Email").fill(email);
  await other.getByLabel("Password").fill(password);
  await other.getByRole("button", { name: "Sign in" }).click();
  await expect(other.getByRole("heading", { level: 1 })).toContainText("Test");
  await other.goto("/tasks");
  await other.getByRole("tab", { name: "Done" }).click();
  await expect(other.getByTestId("task-row").filter({ hasText: "Seed task" })).toBeVisible();

  await quickAdd(page, "Made on device one");
  await synced(page);
  await other.getByRole("tab", { name: "Open" }).click();
  await other.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(other.getByTestId("task-row").filter({ hasText: "Made on device one" })).toBeVisible();
  // Nothing new: the check is tiny.
  const quiet: number[] = [];
  other.on("response", async (r) => {
    if (r.url().includes("/api/data?since=")) quiet.push((await r.body()).length);
  });
  await other.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => quiet.length).toBeGreaterThan(0);
  expect(Math.max(...quiet)).toBeLessThan(200);
  await ctx.close();
});

test("choosing Default priority in quick capture really uses the default", async ({ page }) => {
  await registerUser(page);
  await page.goto("/tasks");
  await page.getByRole("button", { name: "New task" }).first().click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Describe your task").fill("Pay rent high priority");
  await d.getByRole("combobox", { name: "Review priority" }).click();
  await page.getByRole("option", { name: "Default" }).click();
  await d.getByRole("button", { name: "Save task" }).click();
  await synced(page);
  expect((await data(page)).tasks[0].priority).toBe(0);
});
