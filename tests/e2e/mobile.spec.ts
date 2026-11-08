import { expect, test, type Page } from "@playwright/test";
import { registerUser, synced } from "./helpers";

const ROUTES = ["/", "/inbox", "/tasks", "/calendar", "/board", "/projects", "/planner", "/habits", "/focus", "/goals", "/analytics", "/assistant", "/notifications", "/settings"];

const overflow = (page: Page) => page.evaluate(() => {
  const main = document.getElementById("main")!;
  return { doc: document.documentElement.scrollWidth - window.innerWidth, main: main.scrollWidth - main.clientWidth };
});

test("no screen scrolls sideways on a phone", async ({ page }) => {
  await registerUser(page);
  for (const r of ROUTES) {
    await page.goto(r);
    await expect(page.locator("#main")).toBeVisible();
    const o = await overflow(page);
    expect(o.doc, `${r} document overflow`).toBeLessThanOrEqual(0);
    expect(o.main, `${r} main overflow`).toBeLessThanOrEqual(0);
  }
});

test("mobile navigation and quick capture work by touch", async ({ page }) => {
  await registerUser(page);
  await page.getByRole("button", { name: "New task" }).tap();
  await page.getByRole("dialog").getByLabel("Describe your task").fill("Phone task tomorrow");
  await page.getByRole("dialog").getByRole("button", { name: "Save task" }).tap();
  await synced(page);
  await page.getByRole("navigation", { name: "Mobile" }).getByRole("link", { name: "Tasks" }).tap();
  await expect(page).toHaveURL(/\/tasks/);
  await expect(page.getByTestId("task-row").filter({ hasText: "Phone task" })).toBeVisible();
  await page.getByRole("button", { name: "More" }).tap();
  await page.getByRole("dialog").getByRole("link", { name: "Habits" }).tap();
  await expect(page).toHaveURL(/\/habits/);
  await page.goto("/calendar");
  await expect(page.getByRole("tab", { name: "Day" })).toHaveAttribute("aria-selected", "true");
});
