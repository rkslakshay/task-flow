import { expect, type Page } from "@playwright/test";

let counter = 0;

export async function registerUser(page: Page, name = "Test User") {
  const email = `user${Date.now()}${++counter}@example.test`;
  const password = "correct-horse-battery";
  await page.goto("/register");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  const recoveryKey = (await page.getByTestId("recovery-key").textContent())!;
  await page.getByLabel("I have saved this key somewhere safe").check();
  await page.getByRole("button", { name: "Continue to TaskFlow" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name.split(" ")[0]);
  return { email, password, recoveryKey };
}

/** Waits until every change has reached the server. */
export const synced = (page: Page) => expect(page.getByTestId("sync-status")).toHaveAttribute("data-state", "synced", { timeout: 10000 });

/** The device copy (IndexedDB) holds everything shown, so a reload, even offline, reopens it exactly. */
export const savedOnDevice = (page: Page) => expect(page.getByTestId("sync-status")).toHaveAttribute("data-saved", "true", { timeout: 10000 });

export async function quickAdd(page: Page, text: string) {
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "New task" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Describe your task").fill(text);
  await dialog.getByRole("button", { name: "Save task" }).click();
  await expect(dialog).toBeHidden();
}

/** Resolves once the page has rendered two more frames, so it has caught up with any input sent. */
const nextFrames = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(null)))));

/**
 * Drags with real mouse events, in steps so dnd-kit's activation threshold is passed.
 *
 * Each step waits until the page has rendered it, as with a real mouse. Playwright's WebKit can
 * deliver a burst of synthetic moves faster than the page processes them; dnd-kit then judges
 * collisions on a lagging, half-updated layout and could settle one board column too far
 * (measured in Phase 3.8.2: the card was still drawn ~300px behind the pointer). The path,
 * steps and drop point are unchanged.
 */
export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const steps = 14;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 8, from.y + 8, { steps: 4 });
  await nextFrames(page);
  const sx = from.x + 8;
  const sy = from.y + 8;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(sx + ((to.x - sx) * i) / steps, sy + ((to.y - sy) * i) / steps);
    await nextFrames(page);
  }
  await page.waitForTimeout(150);
  await page.mouse.up();
}

export const centre = async (locator: ReturnType<Page["locator"]>) => {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
