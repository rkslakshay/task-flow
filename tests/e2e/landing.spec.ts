import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { registerUser } from "./helpers";

/** The public landing page and its links into the app. */

const seriousViolations = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).include("body").exclude("[data-sonner-toaster]").analyze();
  return violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`);
};

test("signed-out visitors to / land on the landing page, which leads to the demo and sign-in", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Your work, habits, and goals.");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Finally in sync.");

  // In-page navigation.
  for (const [label, id] of [["Features", "features"], ["How it works", "how"], ["Product tour", "preview"], ["Privacy", "privacy"]]) {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: label }).click();
    await expect(page.locator(`#${id}`)).toBeInViewport();
  }

  // Every screenshot actually loads.
  await page.locator("#preview").scrollIntoViewIfNeeded();
  const broken = await page.evaluate(() => Promise.all([...document.images].map(async (img) => {
    img.loading = "eager";
    await img.decode().catch(() => {});
    return img.naturalWidth === 0 ? img.currentSrc || img.src : null;
  })));
  expect(broken.filter(Boolean)).toEqual([]);

  await page.getByRole("link", { name: "View features" }).click();
  await expect(page.locator("#features")).toBeInViewport();

  await page.getByRole("link", { name: "Explore the demo" }).first().click();
  await expect(page).toHaveURL(/\/demo$/);
  await page.getByRole("link", { name: "Home" }).click();
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/login$/);
  // The logo on the sign-in page leads back.
  await page.getByRole("link", { name: "TaskFlow" }).click();
  await expect(page).toHaveURL(/\/welcome$/);
  expect(errors).toEqual([]);
});

test("the product tour is a keyboard-operable tab list", async ({ page }) => {
  await page.goto("/welcome");
  const tabs = page.getByRole("tablist", { name: "Product areas" }).getByRole("tab");
  await expect(tabs).toHaveCount(8);
  await tabs.first().focus();
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toContainText("Calendar");
  await page.keyboard.press("End");
  await expect(page.getByRole("tabpanel")).toContainText("Analytics");
  await page.keyboard.press("ArrowRight");
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
});

test("landing and demo pages have no serious accessibility violations", async ({ page }) => {
  await page.goto("/welcome");
  expect(await seriousViolations(page)).toEqual([]);
  await page.goto("/demo");
  expect(await seriousViolations(page)).toEqual([]);
});

test("signed-in users see a way back into the app instead of sign-in", async ({ page }) => {
  await registerUser(page, "Landing Visitor");
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Landing");
  await page.goto("/welcome");
  await page.getByRole("link", { name: "Open TaskFlow" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Landing");
});
