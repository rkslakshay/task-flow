import { expect, test, type CDPSession, type Page } from "@playwright/test";
import { quickAdd, registerUser, synced } from "./helpers";

test.skip(({ browserName }) => browserName !== "chromium", "Touch injection uses CDP");

async function touchDrag(page: Page, cdp: CDPSession, from: { x: number; y: number }, to: { x: number; y: number }, holdMs = 320) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  await page.waitForTimeout(holdMs);
  for (let i = 1; i <= 14; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 14, y: from.y + ((to.y - from.y) * i) / 14 }] });
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(150);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test("long-press drags a card between board columns", async ({ page }) => {
  await registerUser(page);
  await page.goto("/board");
  await quickAdd(page, "Touch me");
  await synced(page);
  const cdp = await page.context().newCDPSession(page);
  const card = page.getByTestId("kanban-card").filter({ hasText: "Touch me" });
  const box = (await card.boundingBox())!;
  const viewport = page.viewportSize()!;
  await touchDrag(page, cdp, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, { x: viewport.width - 8, y: box.y + 80 });
  await synced(page);
  await expect(page.getByTestId("column-in_progress").getByTestId("kanban-card")).toContainText("Touch me");
});

test("a quick swipe on the board scrolls rather than picking up a card", async ({ page }) => {
  await registerUser(page);
  await page.goto("/board");
  await quickAdd(page, "Swipe past");
  await synced(page);
  const cdp = await page.context().newCDPSession(page);
  const box = (await page.getByTestId("kanban-card").boundingBox())!;
  await touchDrag(page, cdp, { x: box.x + box.width - 10, y: box.y + 20 }, { x: box.x - 200, y: box.y + 20 }, 0);
  await page.waitForTimeout(300);
  await expect(page.getByTestId("column-todo").getByTestId("kanban-card")).toContainText("Swipe past");
  expect(await page.getByTestId("column-todo").locator("..").evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
});

test("long-press moves a calendar block to another time", async ({ page }) => {
  await registerUser(page);
  await page.goto("/calendar");
  await quickAdd(page, "Touch meeting tomorrow at 10am");
  await synced(page);
  await page.getByRole("button", { name: "Next", exact: true }).tap();
  const block = page.getByTestId("calendar-block").filter({ hasText: "Touch meeting" });
  await block.waitFor();
  const cdp = await page.context().newCDPSession(page);
  const box = (await block.boundingBox())!;
  await touchDrag(page, cdp, { x: box.x + 40, y: box.y + 10 }, { x: box.x + 40, y: box.y + 10 + 104 });
  await synced(page);
  await expect(block).toContainText("12:00 PM");
});

test("touch targets are finger-sized and inputs will not trigger iOS zoom", async ({ page }) => {
  await registerUser(page);
  await page.goto("/tasks");
  await quickAdd(page, "Target size today");
  await synced(page);
  const row = page.getByTestId("task-row").first();
  const probe = (sel: string) =>
    row.locator(sel).first().evaluate((el) => {
      const r = el.getBoundingClientRect();
      const before = getComputedStyle(el, "::before");
      const extra = before.content !== "none" ? Math.max(parseFloat(before.width) || 0, parseFloat(before.height) || 0) : 0;
      return Math.max(Math.min(r.width, r.height), extra);
    });
  expect(await probe('[role="checkbox"]'), "check target").toBeGreaterThanOrEqual(32);
  expect(await probe('button[aria-label^="Actions"]'), "menu target").toBeGreaterThanOrEqual(36);

  await page.getByRole("button", { name: "New task" }).tap();
  const size = await page.getByRole("dialog").getByLabel("Describe your task").evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(size).toBeGreaterThanOrEqual(16);
  await page.getByRole("dialog").getByLabel("Describe your task").fill("anything");
  const review = await page.getByRole("dialog").getByLabel("Review title").evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(review).toBeGreaterThanOrEqual(16);
});

test("a toast does not cover the bottom navigation", async ({ page }) => {
  await registerUser(page);
  await page.goto("/tasks");
  await quickAdd(page, "Toast check");
  await page.getByRole("checkbox", { name: /Complete Toast check/ }).tap();
  const toast = page.locator("[data-sonner-toast]").first();
  await toast.waitFor();
  await page.waitForTimeout(400);
  const t = (await toast.boundingBox())!;
  const nav = (await page.getByRole("navigation", { name: "Mobile" }).boundingBox())!;
  expect(t.y + t.height).toBeLessThanOrEqual(nav.y + 1);
});

test("the task dialog fits a phone and scrolls", async ({ page }) => {
  await registerUser(page);
  await page.goto("/tasks");
  await quickAdd(page, "Sheet check");
  await page.getByTestId("task-row").first().tap();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Task title").waitFor();
  await page.waitForTimeout(350); // let the sheet finish sliding in
  const box = (await dialog.boundingBox())!;
  const v = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.width).toBeLessThanOrEqual(v.width);
  expect(box.y + box.height).toBeLessThanOrEqual(v.height + 1);
  // The due date gets the full width, so the date and time are readable.
  expect((await dialog.getByLabel("Due date").boundingBox())!.width).toBeGreaterThan(150);
  const actions = dialog.getByRole("button", { name: "Delete", exact: true });
  await expect(actions).toBeInViewport();
  // The action bar is one row, and long values in selects stay on one line.
  const bar = (await dialog.getByRole("button", { name: "Focus", exact: true }).boundingBox())!;
  expect(Math.abs(bar.y - (await actions.boundingBox())!.y)).toBeLessThan(4);
  for (const name of ["Status", "Priority", "Project"]) {
    const select = dialog.getByRole("combobox", { name });
    expect(await select.evaluate((el) => el.scrollHeight <= el.clientHeight + 1), `${name} text fits`).toBe(true);
  }
});

test("planner overdue banner keeps its sentence readable on a phone", async ({ page }) => {
  await registerUser(page);
  await page.evaluate(() =>
    fetch("/api/commands", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commands: [{ type: "task.create", data: { id: crypto.randomUUID(), title: "Late", dueAt: new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10) + "T00:00:00.000Z", createdAt: new Date().toISOString() } }] }),
    }),
  );
  await page.goto("/planner");
  const text = page.getByTestId("overdue-banner").locator("p");
  await expect(text).toBeVisible();
  // One or two lines, not a word per line.
  expect((await text.boundingBox())!.height).toBeLessThan(60);
  expect((await text.boundingBox())!.width).toBeGreaterThan(200);
});
