import { expect, test } from "@playwright/test";
import { centre, drag, quickAdd, registerUser, savedOnDevice, synced } from "./helpers";

test.describe("authentication", () => {
  test("protects routes, registers, signs out and in, and persists the session", async ({ page }) => {
    await page.goto("/tasks");
    await expect(page).toHaveURL(/\/login\?next=%2Ftasks/);
    const api = await page.request.get("/api/data");
    expect(api.status()).toBe(401);

    const { email, password } = await registerUser(page, "Ada Lovelace");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Ada");

    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Ada");

    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/");
    await expect(page).toHaveURL(/\/welcome$/);
    await page.goto("/login");

    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill("wrong-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator('form [role="alert"]')).toContainText("Incorrect");

    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Ada");
  });

  test("resets a forgotten password with the recovery key", async ({ page }) => {
    const { email, recoveryKey } = await registerUser(page);
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Recovery key").fill("AAAA-BBBB-CCCC-DDDD");
    await page.getByLabel("New password").fill("brand-new-password");
    await page.getByRole("button", { name: "Reset password" }).click();
    await expect(page.locator('form [role="alert"]')).toContainText("do not match");
    await page.getByLabel("Recovery key").fill(recoveryKey);
    await page.getByRole("button", { name: "Reset password" }).click();
    await expect(page.getByText("Password updated")).toBeVisible();
    await expect(page.getByTestId("recovery-key")).not.toHaveText(recoveryKey);
  });

  test("keeps session cookie out of reach of scripts and blocks cross-site writes", async ({ page, context }) => {
    const { email, password } = await registerUser(page);
    const cookie = (await context.cookies()).find((c) => c.name === "tf_session")!;
    expect(cookie.httpOnly).toBe(true);
    // Checks what the server sends: Playwright's WebKit on Windows misreports SameSite from its store.
    const login = await page.request.post("/api/auth/login", { data: { email, password } });
    expect(login.headers()["set-cookie"]).toMatch(/SameSite=lax/i);
    expect(login.headers()["set-cookie"]).toMatch(/HttpOnly/i);
    expect(await page.evaluate(() => document.cookie)).not.toContain("tf_session");
    const res = await page.request.post("/api/commands", { headers: { origin: "https://evil.example", "content-type": "application/json" }, data: { commands: [] } });
    expect(res.status()).toBe(403);
  });
});

test.describe("tasks", () => {
  test("quick capture parses, can be corrected in review, and saves", async ({ page }) => {
    await registerUser(page);
    await page.goto("/inbox");
    const input = page.getByLabel("Describe your task");
    await input.fill("Finish database assignment tomorrow at 6 PM, high priority.");
    const chips = page.getByTestId("parsed-chips");
    await expect(chips).toContainText("Tomorrow, 6:00 PM");
    await expect(chips).toContainText("High priority");
    await expect(page.getByLabel("Review title")).toHaveValue("Finish database assignment");
    await page.getByLabel("Review title").fill("Finish the database assignment");
    await page.getByRole("button", { name: "Save task" }).click();
    const row = page.getByTestId("task-row").filter({ hasText: "Finish the database assignment" });
    await expect(row).toContainText("Tomorrow, 6:00 PM");
    await synced(page);
    await page.reload();
    await expect(page.getByTestId("task-row").filter({ hasText: "Finish the database assignment" })).toBeVisible();
  });

  test("create, edit, subtasks, checklist, duplicate, complete, archive, restore, delete", async ({ page }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await quickAdd(page, "Write report");
    await page.getByTestId("task-row").filter({ hasText: "Write report" }).click();

    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Task title").fill("Write annual report");
    await dialog.getByLabel("Description").fill("Numbers first");
    await dialog.getByLabel("Description").blur();
    await dialog.getByRole("button", { name: "More options" }).click();
    await dialog.getByLabel("Estimate (min)").fill("90");
    await dialog.getByLabel("Estimate (min)").blur();
    await dialog.getByRole("combobox", { name: "Priority" }).click();
    await page.getByRole("option", { name: "Urgent" }).click();
    await dialog.getByLabel("Due date").fill("2030-01-15");
    await dialog.getByLabel("Add subtask").fill("Gather numbers");
    await dialog.getByLabel("Add subtask").press("Enter");
    await dialog.getByLabel("Add checklist item").fill("Check spelling");
    await dialog.getByLabel("Add checklist item").press("Enter");
    await expect(dialog.getByText("Gather numbers")).toBeVisible();
    await expect(dialog.getByText("Check spelling")).toBeVisible();
    await synced(page);

    await page.reload();
    const row = page.getByTestId("task-row").filter({ hasText: "Write annual report" });
    await expect(row).toContainText("Jan 15, 2030");
    await expect(row).toContainText("1h 30m");
    await expect(row).toContainText("0/1");

    await row.click();
    await expect(page.getByRole("dialog").getByLabel("Description")).toHaveValue("Numbers first");
    await expect(page.getByRole("dialog").getByRole("combobox", { name: "Priority" })).toContainText("Urgent");
    await page.getByRole("dialog").getByRole("button", { name: "Duplicate" }).click();
    await expect(page.getByRole("dialog").getByLabel("Task title")).toHaveValue("Write annual report (copy)");
    await page.keyboard.press("Escape");
    const copy = page.getByTestId("task-row").filter({ hasText: "(copy)" });
    await expect(copy).toContainText("0/1");

    await copy.getByRole("checkbox", { name: /Complete/ }).click();
    await expect(copy).toBeHidden();
    await page.getByRole("tab", { name: "Done" }).click();
    await expect(page.getByTestId("task-row").filter({ hasText: "(copy)" })).toBeVisible();

    await page.getByRole("tab", { name: "Open" }).click();
    await row.getByRole("button", { name: /Actions for/ }).click({ force: true });
    await page.getByRole("menuitem", { name: "Archive" }).click();
    await expect(row).toBeHidden();
    await page.getByRole("tab", { name: "Archived" }).click();
    const archived = page.getByTestId("task-row").filter({ hasText: "Write annual report" });
    await archived.getByRole("button", { name: /Actions for/ }).click({ force: true });
    await page.getByRole("menuitem", { name: "Restore" }).click();
    await page.getByRole("tab", { name: "Open" }).click();
    await expect(row).toBeVisible();

    await row.getByRole("button", { name: /Actions for/ }).click({ force: true });
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(row).toBeHidden();
    await synced(page);
    await page.reload();
    await expect(page.getByTestId("task-row").filter({ hasText: "Write annual report" })).toHaveCount(0);
  });

  test("search, filter, sort and bulk actions", async ({ page }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await quickAdd(page, "Apple pie low priority");
    await quickAdd(page, "Banana bread urgent");
    await quickAdd(page, "Cherry tart for 30 min");
    const rows = page.getByTestId("task-row");
    await expect(rows).toHaveCount(3);

    await page.getByLabel("Search tasks").fill("banana");
    await expect(rows).toHaveCount(1);
    await page.getByLabel("Search tasks").fill("");

    await expect(rows.first()).toContainText("Banana"); // priority sort is the default
    await page.getByRole("combobox", { name: "Sort tasks" }).click();
    await page.getByRole("option", { name: "Title" }).click();
    await expect(rows.first()).toContainText("Apple");

    await page.getByRole("button", { name: "Filter" }).click();
    await page.getByRole("button", { name: "Urgent", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Banana");
    await page.getByRole("button", { name: "Filter (1)" }).click();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await page.keyboard.press("Escape");
    await expect(rows).toHaveCount(3);

    await page.getByRole("button", { name: "Select", exact: true }).click();
    await page.getByRole("button", { name: "Select all 3" }).click();
    const bar = page.getByTestId("bulk-bar");
    await expect(bar).toContainText("3 selected");
    await bar.getByRole("button", { name: "Complete" }).click();
    await expect(page.getByText("No open tasks")).toBeVisible();
    await synced(page);
  });

  test("recurring task spawns its next occurrence on completion", async ({ page }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await quickAdd(page, "Water plants every day");
    const row = page.getByTestId("task-row").filter({ hasText: "Water plants" });
    await expect(row).toContainText("Today");
    await row.getByRole("checkbox", { name: /Complete/ }).click();
    await expect(page.getByTestId("task-row").filter({ hasText: "Water plants" })).toContainText("Tomorrow");
    await synced(page);
    await page.reload();
    await expect(page.getByTestId("task-row").filter({ hasText: "Water plants" })).toContainText("Tomorrow");
    await page.getByRole("tab", { name: "Done" }).click();
    await expect(page.getByTestId("task-row").filter({ hasText: "Water plants" })).toHaveCount(1);
  });
});

test.describe("board", () => {
  test("drag between columns persists; filter and add work", async ({ page }) => {
    await registerUser(page);
    await page.goto("/board");
    const todo = page.getByTestId("column-todo");
    const progress = page.getByTestId("column-in_progress");

    await page.getByRole("button", { name: "Add task to In Progress" }).click();
    await page.getByRole("dialog").getByLabel("Describe your task").fill("Started already");
    await page.getByRole("dialog").getByRole("button", { name: "Save task" }).click();
    await expect(progress.getByTestId("kanban-card")).toContainText("Started already");

    await quickAdd(page, "Move me");
    const card = todo.getByTestId("kanban-card").filter({ hasText: "Move me" });
    await expect(card).toBeVisible();
    await synced(page);

    await drag(page, await centre(card), await centre(page.getByTestId("column-in_review")));
    await expect(page.getByTestId("column-in_review").getByTestId("kanban-card")).toContainText("Move me");
    await expect(todo.getByTestId("kanban-card")).toHaveCount(0);
    await synced(page);

    await drag(page, await centre(page.getByTestId("column-in_review").getByTestId("kanban-card")), await centre(page.getByTestId("column-done")));
    await expect(page.getByTestId("column-done").getByTestId("kanban-card")).toContainText("Move me");
    await synced(page);

    await page.reload();
    await expect(page.getByTestId("column-done").getByTestId("kanban-card")).toContainText("Move me");

    await page.getByLabel("Search board").fill("started");
    await expect(page.getByTestId("kanban-card")).toHaveCount(1);
  });
});

test.describe("calendar", () => {
  test("navigates views and reschedules by dragging", async ({ page }) => {
    await registerUser(page);
    await page.goto("/calendar");
    const title = page.getByTestId("calendar-title");
    const initial = await title.textContent();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(title).not.toHaveText(initial!);
    await page.getByRole("button", { name: "Today" }).click();
    await expect(title).toHaveText(initial!);

    await quickAdd(page, "No date yet");
    const chip = page.getByTestId("calendar-chip").filter({ hasText: "No date yet" });
    await expect(chip).toBeVisible();
    await synced(page);

    const today = await page.evaluate(() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    });
    await drag(page, await centre(chip), await centre(page.getByTestId(`day-${today}`)));
    await expect(page.getByTestId(`day-${today}`).getByTestId("calendar-chip")).toContainText("No date yet");
    await expect(page.getByText("All scheduled")).toBeVisible();
    await synced(page);

    await page.getByRole("tab", { name: "Week" }).click();
    await expect(page.getByTestId(`allday-${today}`).getByTestId("calendar-chip")).toContainText("No date yet");

    const slot = page.getByTestId(`slot-${today}-14-0`);
    // Centred, so the drop is not near an edge where the grid scrolls by itself.
    await slot.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await drag(page, await centre(page.getByTestId(`allday-${today}`).getByTestId("calendar-chip")), await centre(slot));
    const block = page.getByTestId("calendar-block").filter({ hasText: "No date yet" });
    await expect(block).toContainText("2:00 PM");
    await synced(page);

    await page.reload();
    await page.getByRole("tab", { name: "Day" }).click();
    await expect(page.getByTestId("calendar-block").filter({ hasText: "No date yet" })).toContainText("2:00 PM");
  });
});

test.describe("projects", () => {
  test("create, add tasks, track progress, edit, delete", async ({ page }) => {
    await registerUser(page);
    await page.goto("/projects");
    await page.getByRole("button", { name: "Create your first project" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name").fill("Website");
    await dialog.getByRole("button", { name: "Color #5f7a86" }).click();
    await dialog.getByRole("button", { name: "Create project" }).click();
    await page.getByTestId("project-card").filter({ hasText: "Website" }).click();
    await expect(page.getByRole("heading", { name: "Website" })).toBeVisible();

    await page.getByRole("button", { name: "Task", exact: true }).click();
    await page.getByRole("dialog").getByLabel("Describe your task").fill("Design homepage");
    await page.getByRole("dialog").getByRole("button", { name: "Save task" }).click();
    await page.getByRole("button", { name: "Task", exact: true }).click();
    await page.getByRole("dialog").getByLabel("Describe your task").fill("Write copy");
    await page.getByRole("dialog").getByRole("button", { name: "Save task" }).click();
    await expect(page.getByText("0 of 2 tasks done")).toBeVisible();
    await page.getByRole("checkbox", { name: "Complete Design homepage" }).click();
    await expect(page.getByText("1 of 2 tasks done")).toBeVisible();
    await expect(page.getByText("50%")).toBeVisible();

    await page.getByRole("tab", { name: "Board" }).click();
    await expect(page.getByTestId("kanban-card")).toHaveCount(2);

    await page.getByRole("button", { name: "Project actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(page).toHaveURL(/\/projects$/);
    await synced(page);
    await page.goto("/tasks");
    await expect(page.getByTestId("task-row").filter({ hasText: "Write copy" })).toBeVisible();
  });
});

test.describe("habits, goals, focus", () => {
  test("habit tracking, streak and persistence", async ({ page }) => {
    await registerUser(page);
    await page.goto("/habits");
    await page.getByRole("button", { name: "Create your first habit" }).click();
    await page.getByRole("dialog").getByLabel("Name").fill("Meditate");
    await page.getByRole("dialog").getByRole("button", { name: "Create habit" }).click();
    const card = page.getByTestId("habit-card").filter({ hasText: "Meditate" });
    await expect(card.getByLabel("Current streak 0 days")).toBeVisible();
    const week = card.locator("button[aria-pressed]");
    await week.nth(6).click();
    await expect(card.getByLabel("Current streak 1 days")).toBeVisible();
    await week.nth(5).click();
    await expect(card.getByLabel("Current streak 2 days")).toBeVisible();
    await expect(page.getByText("1/1")).toBeVisible();
    await synced(page);
    await page.reload();
    await expect(page.getByTestId("habit-card").filter({ hasText: "Meditate" }).getByLabel("Current streak 2 days")).toBeVisible();
    await page.goto("/");
    await expect(page.getByRole("button", { name: /Meditate/ })).toHaveAttribute("aria-pressed", "true");
  });

  test("goal milestones track progress", async ({ page }) => {
    await registerUser(page);
    await page.goto("/goals");
    await page.getByRole("button", { name: "Set your first goal" }).click();
    await page.getByRole("dialog").getByLabel("Title").fill("Learn Spanish");
    await page.getByRole("dialog").getByRole("button", { name: "Create goal" }).click();
    const card = page.getByTestId("goal-card");
    await card.getByRole("button", { name: "Suggest steps" }).click();
    await expect(card.getByText("Define what \"good enough\" looks like")).toBeVisible();
    await expect(card).toContainText("0 of 7 milestones");
    await card.getByRole("checkbox").first().click();
    await expect(card).toContainText("1 of 7 milestones");
    await expect(card).toContainText("14%");
    await synced(page);
    await page.reload();
    await expect(page.getByTestId("goal-card")).toContainText("1 of 7 milestones");
  });

  test("focus timer starts, pauses, survives navigation and records sessions", async ({ page }) => {
    await registerUser(page);
    await page.goto("/settings");
    await page.getByLabel("Focus session (minutes)").fill("1");
    await page.getByLabel("Focus session (minutes)").blur();
    await synced(page);

    await quickAdd(page, "Deep work task");
    await page.goto("/focus");
    await page.getByRole("tab", { name: /Short/ }).click();
    await page.getByRole("tab", { name: /Focus/ }).click();
    const display = page.getByTestId("timer-display");
    await expect(display).toHaveText("01:00");

    await page.getByLabel("Custom session minutes").fill("45");
    await page.getByRole("button", { name: "Set", exact: true }).click();
    await expect(display).toHaveText("45:00");
    await page.getByRole("tab", { name: /Focus/ }).click();
    await expect(display).toHaveText("01:00");

    await page.getByRole("combobox", { name: "Linked task" }).click();
    await page.getByRole("option", { name: "Deep work task" }).click();

    await page.getByRole("button", { name: "Start" }).click();
    await expect(display).not.toHaveText("01:00", { timeout: 4000 });
    await page.getByRole("button", { name: "Pause" }).click();
    const paused = await display.textContent();
    await page.waitForTimeout(1500);
    await expect(display).toHaveText(paused!);

    await page.getByRole("button", { name: "Resume" }).click();
    await page.getByRole("link", { name: "Dashboard" }).first().click();
    await expect(page.getByRole("button", { name: "Pause timer" })).toBeVisible();

    // Jump the clock past the end of the session rather than waiting a minute.
    await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem("taskflow:focus")!);
      state.endsAt = Date.now() - 1000;
      localStorage.setItem("taskflow:focus", JSON.stringify(state));
    });
    await page.goto("/focus");
    await expect(page.getByTestId("focus-history")).toContainText("Deep work task");
    await expect(display).toHaveText(/05:00/);
    await synced(page);
    await page.goto("/analytics");
    await expect(page.getByText("1 sessions all time")).toBeVisible();
  });
});

test.describe("analytics, planner, assistant", () => {
  test("analytics reflect real data only", async ({ page }) => {
    await registerUser(page);
    await page.goto("/analytics");
    await expect(page.getByText("Nothing to measure yet")).toBeVisible();
    await quickAdd(page, "Measured task urgent");
    await page.goto("/tasks");
    await page.getByRole("checkbox", { name: "Complete Measured task" }).click();
    await synced(page);
    await page.goto("/analytics");
    await expect(page.getByText("Tasks completed", { exact: true })).toBeVisible();
    const tile = page.locator("div").filter({ hasText: /^Tasks completed/ }).first();
    await expect(tile).toContainText("1");
    await expect(page.getByText("Current streak", { exact: true })).toBeVisible();
    await expect(page.getByText("1d", { exact: true })).toBeVisible();
    await expect(page.locator("figure").first()).toBeVisible();
    await expect(page.locator("svg.recharts-surface").first()).toBeVisible();
  });

  test("planner suggests without changing anything until applied, and flags overload", async ({ page }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await quickAdd(page, "Important work tomorrow for 2 hours, high priority");
    await quickAdd(page, "Huge job tomorrow for 8 hours");
    await page.goto("/planner");
    // Tomorrow rather than today, so the result does not depend on what time the tests run.
    await page.getByRole("tab", { name: "Tomorrow" }).click();
    await expect(page.getByTestId("overload-warning")).toBeVisible();
    await expect(page.getByTestId("plan-unplanned")).toContainText("Huge job");

    const before = await page.evaluate(() => fetch("/api/data").then((r) => r.json()).then((d) => d.tasks.map((t: { startAt: string | null }) => t.startAt)));
    expect(before.every((s: string | null) => s === null)).toBe(true);

    const slots = page.getByTestId("plan-slots");
    await expect(slots).toContainText("Important work");
    await page.getByRole("button", { name: /Apply/ }).click();
    await synced(page);
    const after = await page.evaluate(() => fetch("/api/data").then((r) => r.json()).then((d) => d.tasks.filter((t: { title: string }) => t.title === "Important work")[0].startAt));
    expect(after).toMatch(/Z$/);
  });

  test("assistant answers from data and acts only when asked", async ({ page }) => {
    await registerUser(page);
    await page.goto("/assistant");
    const box = page.getByLabel("Message the assistant");
    await box.fill("add call the bank tomorrow at 10am");
    await box.press("Enter");
    const reply = page.getByTestId("assistant-reply").last();
    await expect(reply).toContainText("call the bank");
    await expect(reply).toContainText("Tomorrow, 10:00 AM");
    let tasks = await page.evaluate(() => fetch("/api/data").then((r) => r.json()).then((d) => d.tasks.length));
    expect(tasks).toBe(0);
    await reply.getByRole("button", { name: "Add this task" }).click();
    await synced(page);
    tasks = await page.evaluate(() => fetch("/api/data").then((r) => r.json()).then((d) => d.tasks.length));
    expect(tasks).toBe(1);

    await box.fill("what should I do next?");
    await box.press("Enter");
    await expect(page.getByTestId("assistant-reply").last()).toContainText("Start with");

    await box.fill("Break down: learn piano");
    await box.press("Enter");
    await page.getByTestId("assistant-reply").last().getByRole("button", { name: "Create goal with milestones" }).click();
    await synced(page);
    await page.goto("/goals");
    await expect(page.getByTestId("goal-card")).toContainText("learn piano");
  });
});

test.describe("notifications, search, settings", () => {
  test("generates in-app notifications and manages them", async ({ page }) => {
    await registerUser(page);
    // Two days back in UTC is in the past in the test browser's time zone (New York) at any hour;
    // one day back is still "today" there between midnight and 5am UTC.
    const yesterday = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
    await page.goto("/tasks");
    await quickAdd(page, `Late task ${yesterday}`);
    await synced(page);
    await page.waitForTimeout(500);
    await page.reload();
    const bell = page.getByRole("link", { name: /Notifications, 1 unread/ });
    await expect(bell).toBeVisible({ timeout: 8000 });
    await bell.click();
    const item = page.getByTestId("notification").filter({ hasText: "Overdue: Late task" });
    await expect(item).toBeVisible();
    await page.getByRole("button", { name: "Mark all read" }).click();
    await expect(page.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Dismiss/ }).click();
    await expect(page.getByText("No notifications")).toBeVisible();
    await synced(page);
    // A dismissed alert must not come back.
    await page.reload();
    await page.waitForTimeout(2600);
    await expect(page.getByText("No notifications")).toBeVisible();
  });

  test("command palette searches everything and runs actions", async ({ page }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await quickAdd(page, "Findable thing #Zebra");
    await synced(page);
    await page.keyboard.press("Control+k");
    const input = page.getByPlaceholder(/Search tasks, projects/);
    await input.fill("findable");
    await page.getByRole("option", { name: /Findable thing/ }).click();
    await expect(page.getByRole("dialog").getByLabel("Task title")).toHaveValue("Findable thing");
    await page.keyboard.press("Escape");

    await page.keyboard.press("Control+k");
    await input.fill("zebra");
    await page.getByRole("option", { name: /Zebra/i }).first().click();
    await expect(page).toHaveURL(/\/projects\//);

    await page.keyboard.press("Control+k");
    await input.fill("go to habits");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/habits/);

    await page.keyboard.press("g");
    await page.keyboard.press("c");
    await expect(page).toHaveURL(/\/calendar/);
    await page.keyboard.press("c");
    await expect(page.getByRole("dialog").getByLabel("Describe your task")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Shift+?");
    await expect(page.getByRole("dialog").getByText("Keyboard shortcuts")).toBeVisible();
  });

  test("theme, preferences and profile persist; passwords change", async ({ page }) => {
    const { email, password } = await registerUser(page);
    await page.goto("/settings");
    // Warm Cream (light) is the default; switching to dark must stick.
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByRole("button", { name: "dark" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByRole("button", { name: "Rose" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-accent", "rose");
    await page.getByLabel("Name").first().fill("Renamed Person");
    await page.getByLabel("Name").first().blur();
    await page.getByRole("combobox", { name: "Week starts on" }).click();
    await page.getByRole("option", { name: "Sunday" }).click();
    await synced(page);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByLabel("Name").first()).toHaveValue("Renamed Person");
    await expect(page.getByRole("combobox", { name: "Week starts on" })).toContainText("Sunday");

    await page.getByLabel("Current password").fill("wrong");
    await page.getByLabel("New password", { exact: true }).fill("a-new-password-1");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByText("current password is incorrect")).toBeVisible();
    await page.getByLabel("Current password").fill(password);
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByText(/Password changed/)).toBeVisible();
    const ok = await page.request.post("/api/auth/login", { data: { email, password: "a-new-password-1" } });
    expect(ok.ok()).toBe(true);
  });

  test("backup downloads and restores", async ({ page }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await quickAdd(page, "Back me up");
    await synced(page);
    const res = await page.request.get("/api/backup");
    expect(res.ok()).toBe(true);
    const text = await res.text();
    expect(text).toContain("Back me up");
    expect(text).not.toMatch(/passwordHash|recoveryHash|scrypt/);

    await page.getByTestId("task-row").filter({ hasText: "Back me up" }).getByRole("button", { name: /Actions/ }).click({ force: true });
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await synced(page);

    await page.goto("/settings");
    await page.getByLabel("Backup file").setInputFiles({ name: "not-a-backup.json", mimeType: "application/json", buffer: Buffer.from('{"hello":"world"}') });
    // Rejected on the spot, before anything is sent.
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText("not a TaskFlow backup");
    await expect(page.getByRole("button", { name: "Merge" })).toHaveCount(0);
    await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).last().click();

    await page.getByLabel("Backup file").setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(text) });
    await expect(page.getByTestId("backup-summary")).toContainText("tasks");
    const replace = page.getByRole("button", { name: "Replace everything" });
    await expect(replace).toBeDisabled();
    await page.getByRole("checkbox", { name: "I understand Replace deletes my current data" }).click();
    await replace.click();
    await expect(page.getByText("Backup restored")).toBeVisible();
    await page.goto("/tasks");
    await expect(page.getByTestId("task-row").filter({ hasText: "Back me up" })).toBeVisible();
  });

  test("one user can never see another's data", async ({ browser }) => {
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    const a = await contextA.newPage();
    await registerUser(a, "Alice A");
    await a.goto("/tasks");
    await quickAdd(a, "Alice's secret");
    await synced(a);
    const taskId = await a.evaluate(() => fetch("/api/data").then((r) => r.json()).then((d) => d.tasks[0].id));

    const b = await contextB.newPage();
    await registerUser(b, "Bob B");
    const data = await b.evaluate(() => fetch("/api/data").then((r) => r.json()));
    expect(data.tasks).toEqual([]);
    await b.evaluate((id) => fetch("/api/commands", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ commands: [{ type: "task.delete", id }, { type: "task.update", id, patch: { title: "hacked" }, at: new Date().toISOString() }] }) }), taskId);
    const still = await a.evaluate(() => fetch("/api/data").then((r) => r.json()).then((d) => d.tasks[0].title));
    expect(still).toBe("Alice's secret");
    await contextA.close();
    await contextB.close();
  });

  test("several open tabs stay in step and keep working", async ({ page, context }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await synced(page);
    const tabs = [page];
    for (const route of ["/tasks", "/board", "/calendar"]) {
      const tab = await context.newPage();
      await tab.goto(route);
      await tab.locator("#main h1").first().waitFor();
      tabs.push(tab);
    }
    await quickAdd(page, "Shared across tabs");
    await synced(page);
    await expect(tabs[1].getByTestId("task-row").filter({ hasText: "Shared across tabs" })).toBeVisible();
    await expect(tabs[2].getByTestId("kanban-card").filter({ hasText: "Shared across tabs" })).toBeVisible();
    // A new navigation still loads promptly with the others open.
    await tabs[3].goto("/tasks");
    await expect(tabs[3].getByTestId("task-row").filter({ hasText: "Shared across tabs" })).toBeVisible();
    for (const tab of tabs.slice(1)) await tab.close();
  });
});

test.describe("PWA and offline", () => {
  test("is installable", async ({ page }) => {
    await page.goto("/login");
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    const manifest = await (await page.request.get(href!)).json();
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.some((i: { sizes: string }) => i.sizes === "512x512")).toBe(true);
    for (const icon of manifest.icons) expect((await page.request.get(icon.src)).ok()).toBe(true);
    expect((await page.request.get("/sw.js")).ok()).toBe(true);
  });

  test("works offline: opens, reads, edits, and syncs on reconnect", async ({ page, context }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await quickAdd(page, "Online task");
    await synced(page);
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      void reg;
    });
    // Let the service worker take control and finish caching the shell.
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15000 }).toBe(true);
    await expect.poll(() => page.evaluate(async () => {
      const cache = await caches.open("tf-pages-v2");
      return (await cache.keys()).length;
    }), { timeout: 20000 }).toBeGreaterThan(10);
    await expect.poll(() => page.evaluate(async () => (await (await caches.open("tf-pages-v2")).match("/tasks")) !== undefined), { timeout: 10000 }).toBe(true);

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId("task-row").filter({ hasText: "Online task" })).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("sync-status")).toHaveAttribute("data-state", "offline", { timeout: 10000 });

    await quickAdd(page, "Made while offline");
    const offlineRow = page.getByTestId("task-row").filter({ hasText: "Made while offline" });
    await expect(offlineRow).toBeVisible();
    await page.getByTestId("task-row").filter({ hasText: "Online task" }).getByRole("checkbox", { name: /Complete/ }).click();

    // Offline navigation to another cached screen, and a full reload, keep the queued work.
    await page.reload();
    await expect(page.getByTestId("task-row").filter({ hasText: "Made while offline" })).toBeVisible({ timeout: 15000 });
    await page.goto("/board").catch(() => {});
    await expect(page.getByTestId("kanban-card").filter({ hasText: "Made while offline" })).toBeVisible({ timeout: 15000 });

    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await synced(page);
    const data = await page.evaluate(() => fetch("/api/data").then((r) => r.json()));
    const titles = data.tasks.map((t: { title: string }) => t.title);
    expect(titles).toContain("Made while offline");
    expect(data.tasks.find((t: { title: string }) => t.title === "Online task").status).toBe("done");
  });
});

test.describe("security headers", () => {
  test("every page has an enforcing CSP with a fresh nonce, and nothing violates it", async ({ page }) => {
    // Collected from the first script on every page, before anything else runs.
    await page.addInitScript(() => {
      (window as unknown as { cspViolations: string[] }).cspViolations = [];
      document.addEventListener("securitypolicyviolation", (e) => (window as unknown as { cspViolations: string[] }).cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    const seen: string[] = [];
    const check = async (path: string) => {
      const res = await page.goto(path);
      await page.waitForLoadState("networkidle");
      const csp = res!.headers()["content-security-policy"] ?? "";
      const script = csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("script-src")) ?? "";
      expect(script, path).toMatch(/'nonce-[A-Za-z0-9+/=_-]+'/);
      expect(script, path).toContain("'strict-dynamic'");
      expect(script, path).not.toContain("unsafe-inline");
      expect(script, path).not.toContain("unsafe-eval");
      for (const d of ["object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'", "default-src 'self'"]) expect(csp, path).toContain(d);
      // Served over plain HTTP here, so no HSTS: browsers would ignore it, and local use stays HTTP.
      expect(res!.headers()["strict-transport-security"], path).toBeUndefined();
      seen.push(csp);
      expect(await page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations), path).toEqual([]);
    };
    for (const p of ["/welcome", "/login", "/register", "/forgot", "/demo"]) await check(p);
    await registerUser(page);
    await quickAdd(page, "CSP check");
    for (const p of ["/", "/tasks", "/board", "/calendar", "/planner", "/habits", "/focus", "/goals", "/analytics", "/assistant", "/settings"]) await check(p);
    // The interface still works under the policy: a dialog opens, the service worker registers.
    await page.getByRole("button", { name: /Search or run a command/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    expect(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()))).toBe(true);
    // A new nonce for every response.
    const nonces = seen.map((c) => /'nonce-([^']+)'/.exec(c)?.[1]);
    expect(new Set(nonces).size).toBe(nonces.length);
    expect(await page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations)).toEqual([]);
  });
});

test.describe("device copy", () => {
  test("once the app reports the device copy saved, an immediate offline reload reopens exactly that", async ({ page, context }) => {
    await registerUser(page);
    await page.goto("/tasks");
    await quickAdd(page, "Saved before going offline");
    await synced(page);
    await savedOnDevice(page);
    // Let the service worker take control and cache this screen.
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15000 }).toBe(true);
    await expect.poll(() => page.evaluate(async () => (await (await caches.open("tf-pages-v2")).match("/tasks")) !== undefined), { timeout: 20000 }).toBe(true);
    // An online reload downloads the server copy again; wait for the app to say it is saved, then
    // go offline at once.
    await synced(page);
    await savedOnDevice(page);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId("task-row").filter({ hasText: "Saved before going offline" })).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("sync-status")).toHaveAttribute("data-state", "offline", { timeout: 10000 });
    await context.setOffline(false);
  });
});
