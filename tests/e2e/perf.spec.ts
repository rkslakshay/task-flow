import { expect, test, type Page } from "@playwright/test";
import { registerUser, synced } from "./helpers";

/** Stress test: a heavy account, far beyond normal use. Budgets are in milliseconds. */
const COUNT = 5000;

async function seed(page: Page) {
  const now = Date.now();
  const projects = Array.from({ length: 20 }, (_, i) => ({ type: "project.create", data: { id: crypto.randomUUID(), name: `Project ${i}`, createdAt: new Date(now).toISOString() } }));
  const ids = projects.map((p) => p.data.id);
  const tasks = Array.from({ length: COUNT }, (_, i) => {
    const done = i % 2 === 0;
    const d = new Date(now - (i % 200) * 86400000).toISOString();
    return { type: "task.create", data: { id: crypto.randomUUID(), title: `Stress task number ${i}`, projectId: ids[i % 20], priority: i % 5, status: done ? "done" : "todo", completedAt: done ? d : null, dueAt: new Date(now + ((i % 60) - 30) * 86400000).toISOString(), timed: true, estimateMinutes: 30, createdAt: d, position: i } };
  });
  const all = [...projects, ...tasks];
  await page.evaluate(async (cmds) => {
    for (let i = 0; i < cmds.length; i += 100) {
      await fetch("/api/commands", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ commands: cmds.slice(i, i + 100) }) });
    }
  }, all);
}

test("stays responsive with 5,000 tasks", async ({ page }) => {
  test.setTimeout(400000);
  await registerUser(page);
  await seed(page);
  const results: Record<string, number> = {};

  const api = await page.evaluate(async () => {
    const t = performance.now();
    const r = await fetch("/api/data");
    const text = await r.text();
    return { ms: performance.now() - t, kb: text.length / 1024 };
  });
  results["snapshot API"] = api.ms;
  results["snapshot KB"] = api.kb;

  const timed = async (name: string, fn: () => Promise<void>) => {
    const t = Date.now();
    await fn();
    results[name] = Date.now() - t;
  };
  for (const [route, sel] of [["/", "#main h1"], ["/tasks", '[data-testid="task-row"]'], ["/board", '[data-testid="kanban-card"]'], ["/calendar", '[data-testid="calendar-title"]'], ["/analytics", "svg.recharts-surface"], ["/planner", "#main h1"]] as const) {
    await timed(`load ${route}`, async () => {
      await page.goto(route);
      await page.locator(sel).first().waitFor({ timeout: 60000 });
    });
  }

  await page.goto("/tasks");
  await page.getByTestId("task-row").first().waitFor();
  await timed("search keystroke", async () => {
    await page.getByLabel("Search tasks").fill("number 4243");
    await expect(page.getByTestId("task-row")).toHaveCount(1, { timeout: 30000 });
  });
  await page.getByLabel("Search tasks").fill("");
  await page.getByTestId("task-row").nth(2).waitFor();
  await timed("complete a task", async () => {
    const before = await page.getByTestId("task-row").first().textContent();
    await page.getByTestId("task-row").first().getByRole("checkbox", { name: /Complete/ }).click();
    await expect(page.getByTestId("task-row").first()).not.toHaveText(before!, { timeout: 30000 });
  });
  await synced(page);
  await timed("open task dialog", async () => {
    await page.getByTestId("task-row").first().click();
    await page.getByRole("dialog").getByLabel("Task title").waitFor();
  });
  await page.keyboard.press("Escape");
  results["DOM nodes on /tasks"] = await page.evaluate(() => document.querySelectorAll("*").length);
  await timed("palette finds task 4999", async () => {
    await page.keyboard.press("Control+k");
    await page.getByPlaceholder(/Search tasks, projects/).fill("number 4999");
    await page.getByRole("option", { name: /number 4999/ }).waitFor({ timeout: 8000 });
  }).catch(() => {
    results["palette finds task 4999"] = -1;
  });
  console.log(JSON.stringify(results, null, 1));
  expect(results["palette finds task 4999"], "palette must find any task").toBeGreaterThan(0);
  // Budgets for an extreme account. Anything over these is a defect, not a nuance.
  expect(results["search keystroke"]).toBeLessThan(1500);
  expect(results["complete a task"]).toBeLessThan(1000);
  expect(results["open task dialog"]).toBeLessThan(1000);
  expect(results["load /tasks"]).toBeLessThan(5000);
  expect(results["DOM nodes on /tasks"]).toBeLessThan(15000);
});
