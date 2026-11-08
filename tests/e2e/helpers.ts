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

export async function quickAdd(page: Page, text: string) {
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "New task" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Describe your task").fill(text);
  await dialog.getByRole("button", { name: "Save task" }).click();
  await expect(dialog).toBeHidden();
}

/** Drags with real mouse events, in steps so dnd-kit's activation threshold is passed. */
export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 8, from.y + 8, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 14 });
  await page.waitForTimeout(150);
  await page.mouse.up();
}

export const centre = async (locator: ReturnType<Page["locator"]>) => {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
