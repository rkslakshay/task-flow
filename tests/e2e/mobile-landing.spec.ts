import { expect, test } from "@playwright/test";

/** The public pages on a phone: nothing wider than the screen, and the main actions reachable. */

for (const path of ["/welcome", "/demo", "/login"]) {
  test(`${path} fits a phone screen`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("load");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test("the landing page's main actions work on a phone", async ({ page }) => {
  await page.goto("/welcome");
  await expect(page.getByRole("link", { name: "Try the demo" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toBeVisible();
  await page.getByRole("link", { name: "Explore the demo" }).first().tap();
  await expect(page).toHaveURL(/\/demo$/);
});
