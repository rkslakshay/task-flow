import { expect, test, type Page } from "@playwright/test";
import { quickAdd, registerUser, synced } from "./helpers";

/** Every menu item and secondary action, checked for its actual effect rather than just for not crashing. */

const data = (page: Page) => page.evaluate(() => fetch("/api/data").then((r) => r.json()));
const send = (page: Page, commands: unknown[]) =>
  page.evaluate((c) => fetch("/api/commands", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ commands: c }) }), commands);
const now = () => new Date().toISOString();

test("task menu: focus on this links the timer to the task", async ({ page }) => {
  await registerUser(page);
  await page.goto("/tasks");
  await quickAdd(page, "Focus target");
  await page.getByTestId("task-row").getByRole("button", { name: /Actions for/ }).click({ force: true });
  await page.getByRole("menuitem", { name: "Focus on this" }).click();
  await expect(page).toHaveURL(/focus/);
  await expect(page.getByRole("combobox", { name: "Linked task" })).toContainText("Focus target");
});

test("task dialog: labels, categories, recurrence, status and project all persist", async ({ page }) => {
  await registerUser(page);
  const projectId = crypto.randomUUID();
  await send(page, [
    { type: "project.create", data: { id: projectId, name: "Alpha", createdAt: now() } },
    { type: "category.create", data: { id: crypto.randomUUID(), name: "Work", color: "#60a5fa" } },
  ]);
  await page.goto("/tasks");
  await quickAdd(page, "Rich task");
  await page.getByTestId("task-row").filter({ hasText: "Rich task" }).click();
  const d = page.getByRole("dialog");
  await d.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("option", { name: "In Review" }).click();
  await d.getByRole("combobox", { name: "Project" }).click();
  await page.getByRole("option", { name: "Alpha" }).click();
  await d.getByRole("button", { name: "More options" }).click();
  await d.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: "Work" }).click();
  await d.getByRole("combobox", { name: "Reminder" }).click();
  await page.getByRole("option", { name: "1 hour before" }).click();
  await d.getByRole("combobox", { name: "Repeat frequency" }).click();
  await page.getByRole("option", { name: "Weekly" }).click();
  await d.getByRole("button", { name: "Wednesday" }).click();
  await d.getByRole("button", { name: "Add label" }).click();
  await page.getByPlaceholder("New label").fill("urgent-ish");
  await page.getByPlaceholder("New label").press("Enter");
  await page.keyboard.press("Escape");
  await d.getByLabel("Start date").fill("2030-03-01");
  await d.getByLabel("Due date").fill("2030-03-05");
  await d.getByLabel("Due time").fill("17:30");
  await d.getByLabel("Actual (min)").fill("12");
  await d.getByLabel("Actual (min)").blur();
  await synced(page);
  const t = (await data(page)).tasks[0];
  expect(t).toMatchObject({ status: "in_review", projectId, reminderMinutes: 60, timed: true, actualMinutes: 12, inbox: false });
  expect(t.recurrence).toMatchObject({ freq: "weekly", weekdays: [3] });
  expect(t.categoryId).toBeTruthy();
  expect(t.labelIds).toHaveLength(1);
  expect(t.dueAt).toMatch(/Z$/);
  expect(new Date(t.dueAt).getTime()).toBeGreaterThan(new Date(t.startAt).getTime());

  await page.reload();
  await page.getByTestId("task-row").filter({ hasText: "Rich task" }).click();
  await expect(d.getByLabel("Due time")).toHaveValue("17:30");
  await expect(d.getByText("urgent-ish")).toBeVisible();
  // Removing the dates clears them properly.
  await d.getByLabel("Due date").fill("");
  await d.getByLabel("Start date").fill("");
  await synced(page);
  const cleared = (await data(page)).tasks[0];
  expect(cleared.dueAt).toBeNull();
  expect(cleared.startAt).toBeNull();
});

test("subtasks open, complete and delete from the dialog", async ({ page }) => {
  await registerUser(page);
  await page.goto("/tasks");
  await quickAdd(page, "Parent");
  await page.getByTestId("task-row").click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Add subtask").fill("Child one");
  await d.getByLabel("Add subtask").press("Enter");
  await d.getByLabel("Add subtask").fill("Child two");
  await d.getByLabel("Add subtask").press("Enter");
  await d.getByRole("checkbox", { name: "Complete Child one" }).click();
  await expect(d.getByText("(1/2)")).toBeVisible();
  await d.getByRole("button", { name: "Child two", exact: true }).click();
  await expect(d.getByLabel("Task title")).toHaveValue("Child two");
  await d.getByRole("button", { name: "Back to parent task" }).click();
  await expect(d.getByLabel("Task title")).toHaveValue("Parent");
  await d.getByRole("button", { name: "Delete subtask Child two" }).click();
  await expect(d.getByText("(1/1)")).toBeVisible();
  await synced(page);
});

test("project: edit, archive and restore", async ({ page }) => {
  await registerUser(page);
  const id = crypto.randomUUID();
  await send(page, [{ type: "project.create", data: { id, name: "Old name", createdAt: now() } }]);
  await page.goto(`/projects/${id}`);
  await page.getByRole("button", { name: "Project actions" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const d = page.getByRole("dialog");
  await expect(d.getByLabel("Name")).toHaveValue("Old name");
  await d.getByLabel("Name").fill("New name");
  await d.getByLabel("Deadline").fill("2031-01-02");
  await d.getByRole("button", { name: "Icon rocket" }).click();
  await d.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "New name" })).toBeVisible();
  await expect(page.getByText("Due Jan 2, 2031")).toBeVisible();
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).pointerEvents)).not.toBe("none");

  await page.getByRole("button", { name: "Project actions" }).click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await page.goto("/projects");
  await expect(page.getByTestId("project-card")).toHaveCount(0);
  await page.getByRole("tab", { name: "Archived" }).click();
  await page.getByTestId("project-card").click();
  await page.getByRole("button", { name: "Project actions" }).click();
  await page.getByRole("menuitem", { name: "Restore" }).click();
  await synced(page);
  await page.goto("/projects");
  await expect(page.getByTestId("project-card")).toHaveCount(1);
});

test("habit: edit, weekly target, calendar correction, archive, restore, delete", async ({ page }) => {
  await registerUser(page);
  await page.goto("/habits");
  await page.getByRole("button", { name: "New habit" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Name").fill("Run");
  await d.getByRole("combobox", { name: "Frequency" }).click();
  await page.getByRole("option", { name: "Times per week" }).click();
  await d.getByLabel("Times per week").fill("3");
  await d.getByRole("button", { name: "Create habit" }).click();
  const card = page.getByTestId("habit-card");
  await expect(card).toContainText("0 of 3 this week");

  await card.getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await d.getByLabel("Name").fill("Long run");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(card).toContainText("Long run");

  const today = await page.evaluate(() => new Date().toLocaleDateString("en-US", { month: "long", day: "numeric" }));
  await page.getByRole("button", { name: new RegExp(`^${today}: not done`) }).click();
  await expect(page.getByRole("button", { name: new RegExp(`^${today}: done`) })).toBeVisible();

  await card.getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await expect(page.getByTestId("habit-card")).toHaveCount(0);
  await page.getByText("Archived (1)").click();
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByTestId("habit-card")).toHaveCount(1);

  await page.getByTestId("habit-card").getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByTestId("habit-card")).toHaveCount(0);
  await synced(page);
  expect((await data(page)).habits).toEqual([]);
});

test("goal: edit, link project, achieve, reactivate, drop, delete", async ({ page }) => {
  await registerUser(page);
  const projectId = crypto.randomUUID();
  await send(page, [{ type: "project.create", data: { id: projectId, name: "Linked one", createdAt: now() } }]);
  await page.goto("/goals");
  await page.getByRole("button", { name: "New goal" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Title").fill("Big goal");
  await d.getByLabel("Target date").fill("2031-05-05");
  await d.getByRole("button", { name: "Linked one" }).click();
  await d.getByRole("button", { name: "Create goal" }).click();
  const card = page.getByTestId("goal-card");
  await expect(card).toContainText("Linked one");
  await expect(card).toContainText("May 5, 2031");

  await card.getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect(d.getByLabel("Title")).toHaveValue("Big goal");
  await d.getByLabel("Title").fill("Bigger goal");
  await d.getByRole("button", { name: "Linked one" }).click();
  await d.getByRole("button", { name: "Save" }).click();
  await expect(card).toContainText("Bigger goal");
  await expect(card).not.toContainText("Linked one");

  await card.getByLabel("Add milestone to Bigger goal").fill("Step 1");
  await card.getByLabel("Add milestone to Bigger goal").press("Enter");
  await card.getByRole("checkbox", { name: "Step 1" }).click();
  await card.getByRole("button", { name: "Mark achieved" }).click();
  await expect(page.getByTestId("goal-card")).toHaveCount(0);
  await page.getByRole("tab", { name: "Achieved" }).click();
  const achieved = page.getByTestId("goal-card");
  await achieved.getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Reactivate" }).click();
  await page.getByRole("tab", { name: "Active" }).click();
  await page.getByTestId("goal-card").getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Drop" }).click();
  await page.getByRole("tab", { name: "Dropped" }).click();
  await page.getByTestId("goal-card").getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await synced(page);
  expect((await data(page)).goals).toEqual([]);
});

test("planner: apply, undo and move to next day", async ({ page }) => {
  await registerUser(page);
  const tomorrow = await page.evaluate(() => {
    const d = new Date(Date.now() + 86400000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  await send(page, [
    { type: "task.create", data: { id: crypto.randomUUID(), title: "Plan A", dueAt: `${tomorrow}T00:00:00.000Z`, estimateMinutes: 30, createdAt: now() } },
    { type: "task.create", data: { id: crypto.randomUUID(), title: "Too big", dueAt: `${tomorrow}T00:00:00.000Z`, estimateMinutes: 500, createdAt: now() } },
  ]);
  await page.goto("/planner");
  await page.getByRole("tab", { name: "Tomorrow" }).click();
  await page.getByRole("button", { name: /Apply 1/ }).click();
  await synced(page);
  const applied = (await data(page)).tasks.find((t: { title: string }) => t.title === "Plan A");
  expect(applied.startAt).toBeTruthy();
  await page.getByRole("button", { name: "Undo" }).click();
  await synced(page);
  const undone = (await data(page)).tasks.find((t: { title: string }) => t.title === "Plan A");
  expect(undone.startAt).toBeNull();
  expect(undone.timed).toBe(false);
  expect(undone.dueAt).toBe(`${tomorrow}T00:00:00.000Z`);

  await page.getByTestId("plan-unplanned").getByRole("button", { name: "Next day" }).click();
  await synced(page);
  const moved = (await data(page)).tasks.find((t: { title: string }) => t.title === "Too big");
  expect(moved.dueAt.slice(0, 10) > tomorrow).toBe(true);
});

test("calendar: filters, overflow link and deadline markers", async ({ page }) => {
  await registerUser(page);
  const p1 = crypto.randomUUID();
  const today = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  const later = await page.evaluate(() => {
    const d = new Date(Date.now() + 86400000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  await send(page, [
    { type: "project.create", data: { id: p1, name: "Filter me", createdAt: now() } },
    ...[1, 2, 3, 4, 5].map((i) => ({ type: "task.create", data: { id: crypto.randomUUID(), title: `Same day ${i}`, projectId: i === 1 ? p1 : null, priority: i === 2 ? 4 : 0, dueAt: `${today}T00:00:00.000Z`, createdAt: now() } })),
    { type: "task.create", data: { id: crypto.randomUUID(), title: "Long job", startAt: `${today}T00:00:00.000Z`, dueAt: `${later}T00:00:00.000Z`, createdAt: now() } },
  ]);
  await page.goto("/calendar");
  const cell = page.getByTestId(`day-${today}`);
  await expect(cell.getByRole("button", { name: /Show all 6 tasks/ })).toBeVisible();
  await expect(page.getByTestId("calendar-deadline").filter({ hasText: "Long job" })).toBeVisible();
  await page.getByTestId("calendar-deadline").first().click();
  await expect(page.getByRole("dialog").getByLabel("Task title")).toHaveValue("Long job");
  await page.keyboard.press("Escape");

  await page.getByRole("combobox", { name: "Filter by project" }).click();
  await page.getByRole("option", { name: "Filter me" }).click();
  await expect(cell.getByTestId("calendar-chip")).toHaveCount(1);
  await page.getByRole("combobox", { name: "Filter by project" }).click();
  await page.getByRole("option", { name: "All projects" }).click();
  await page.getByRole("combobox", { name: "Filter by priority" }).click();
  await page.getByRole("option", { name: "Urgent" }).click();
  await expect(cell.getByTestId("calendar-chip")).toHaveCount(1);
  await expect(cell.getByTestId("calendar-chip")).toContainText("Same day 2");
  await page.getByRole("combobox", { name: "Filter by priority" }).click();
  await page.getByRole("option", { name: "Any priority" }).click();

  await cell.getByRole("button", { name: /Show all 6 tasks/ }).click();
  await expect(page.getByRole("tab", { name: "Day" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("calendar-chip").filter({ hasText: "Same day" })).toHaveCount(5);
});

test("settings: labels and categories, timezone, notification switches, working hours", async ({ page }) => {
  await registerUser(page);
  await page.goto("/settings");
  await page.getByLabel("New label name").fill("alpha");
  await page.getByRole("button", { name: "Add label" }).click();
  await page.getByLabel("New category name").fill("beta");
  await page.getByRole("button", { name: "Add category" }).click();
  await expect(page.getByRole("button", { name: "Delete alpha" })).toBeVisible();
  await page.getByRole("button", { name: "Delete beta" }).click();
  await expect(page.getByRole("button", { name: "Delete beta" })).toHaveCount(0);

  await page.getByRole("switch", { name: "Overdue alerts" }).click();
  await page.getByRole("switch", { name: "Habit reminders" }).click();
  await page.getByLabel("Working hours start").fill("08:00");
  await page.getByLabel("Working hours start").blur();
  await page.getByRole("combobox", { name: "Timezone" }).click();
  await page.getByRole("option", { name: "Asia/Tokyo" }).click();
  await synced(page);
  const s = (await data(page)).user.settings;
  expect(s).toMatchObject({ notifyOverdue: false, notifyHabits: false, workStart: "08:00", timezone: "Asia/Tokyo" });
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Timezone" })).toContainText("Asia/Tokyo");
  await expect(page.getByText("This device is set to")).toBeVisible();
});

test("account: change email, new recovery key, delete account", async ({ page, browser }) => {
  const { email, password, recoveryKey } = await registerUser(page);
  await page.goto("/settings");
  const newEmail = `changed${Date.now()}@example.test`;
  await page.getByLabel("Email").fill(newEmail);
  await page.getByLabel("Confirm with password").fill(password);
  await page.getByRole("button", { name: "Change", exact: true }).click();
  await expect(page.getByText("Email updated")).toBeVisible();
  const ctx = await browser.newContext({ baseURL: "http://localhost:3100" });
  expect((await ctx.request.post("/api/auth/login", { data: { email, password } })).status()).toBe(401);
  expect((await ctx.request.post("/api/auth/login", { data: { email: newEmail, password } })).ok()).toBe(true);
  await ctx.close();

  await page.getByPlaceholder("Password").first().fill(password);
  await page.getByRole("button", { name: "Generate" }).click();
  await expect(page.getByText("Save this now")).toBeVisible();
  const ctx2 = await browser.newContext({ baseURL: "http://localhost:3100" });
  expect((await ctx2.request.post("/api/auth/recover", { data: { email: newEmail, recoveryKey, password: "whatever-pass-1" } })).status()).toBe(401);
  await ctx2.close();

  await page.getByLabel("Delete account").fill(password);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete account" }).click();
  await expect(page).toHaveURL(/register/);
  expect((await page.request.get("/api/data")).status()).toBe(401);
});

test("shell: sidebar collapse persists, theme toggles from the menu, shortcuts list opens", async ({ page }) => {
  await registerUser(page);
  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  const width = () => page.locator("aside").evaluate((el) => el.getBoundingClientRect().width);
  await expect.poll(width).toBeLessThan(80);
  await page.reload();
  await expect.poll(width).toBeLessThan(80);

  await page.getByRole("button", { name: /account menu/ }).click();
  await page.getByRole("menuitem", { name: "Light mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: /account menu/ }).click();
  await page.getByRole("menuitem", { name: "Keyboard shortcuts" }).click();
  await expect(page.getByRole("dialog")).toContainText("Command palette");
});

test("inbox and task undo actions", async ({ page }) => {
  await registerUser(page);
  await page.goto("/inbox");
  await page.getByLabel("Describe your task").fill("Sort me out");
  await page.getByRole("button", { name: "Save task" }).click();
  await page.getByRole("button", { name: "Mark Sort me out as sorted" }).click();
  await expect(page.getByText("Inbox zero")).toBeVisible();
  await page.goto("/tasks");
  const row = page.getByTestId("task-row").filter({ hasText: "Sort me out" });
  await row.getByRole("checkbox", { name: /Complete/ }).click();
  await expect(row).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: /Actions for/ }).click({ force: true });
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row).toBeVisible();
  await synced(page);
});
