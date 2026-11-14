/**
 * Captures the portfolio screenshots from the real app, signed in as the demo personas.
 *
 * It never touches data/taskflow.db: it seeds a separate throwaway database
 * (data/portfolio.db), starts its own production server on port 3200, and writes
 *   portfolio/screenshots/*.png   full-size images for the portfolio and README
 *   public/screens/*.png          the same images, served by the landing page
 *
 * Usage: npm run build && npm run screenshots
 */
import { spawn, execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "@playwright/test";

const PORT = 3200;
const BASE = `http://localhost:${PORT}`;
const DB_FILE = "data/portfolio.db";
const DB = `file:./${DB_FILE}`;
const OUT = "portfolio/screenshots";
const PUBLIC_OUT = "public/screens";
const VIEWPORT = { width: 1440, height: 900 };
const PASSWORD = "taskflow-demo";

type Shot = {
  file: string;
  path: string;
  as?: string;
  /** Signs up a brand-new account instead, to show the first-run experience. */
  newUser?: boolean;
  /** Prepares the page after it loads, e.g. picks a view. */
  prepare?: (page: Page) => Promise<void>;
  mobile?: boolean;
  /** Also copied to public/screens for the landing page. */
  publish?: boolean;
};

const SHOTS: Shot[] = [
  { file: "01-landing", path: "/welcome" },
  { file: "02-demo-selection", path: "/demo" },
  { file: "03-dashboard", path: "/", as: "ben", publish: true },
  { file: "04-tasks", path: "/tasks", as: "ben", publish: true },
  { file: "05-calendar", path: "/calendar", as: "chloe", publish: true },
  { file: "06-kanban", path: "/board", as: "ben", publish: true },
  { file: "07-day-planner", path: "/planner", as: "daniel", publish: true },
  { file: "08-focus", path: "/focus", as: "aisha", publish: true },
  { file: "09-habits", path: "/habits", as: "elena", publish: true },
  { file: "10-goals", path: "/goals", as: "elena", publish: true },
  { file: "11-analytics", path: "/analytics", as: "ben", publish: true },
  { file: "12-mobile-dashboard", path: "/", as: "elena", mobile: true },
  { file: "13-first-run-onboarding", path: "/", newUser: true },
];

const only = process.argv.slice(2);

function freshDatabase() {
  for (const suffix of ["", "-wal", "-shm"]) rmSync(DB_FILE + suffix, { force: true });
  execFileSync("npx", ["tsx", "scripts/seed.mts"], { env: { ...process.env, DATABASE_URL: DB }, stdio: "inherit", shell: true });
}

async function startServer() {
  const server = spawn("npx", ["next", "start", "-p", String(PORT)], {
    env: { ...process.env, DATABASE_URL: DB, TASKFLOW_DEMO_MODE: "on" },
    stdio: "ignore",
    shell: true,
  });
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${BASE}/login`)).ok) return server;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("The server did not start. Run `npm run build` first.");
}

function stopServer(server: ReturnType<typeof spawn>) {
  if (process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    } catch {}
  } else server.kill("SIGTERM");
}

async function register(context: BrowserContext) {
  const res = await context.request.post(`${BASE}/api/auth/register`, {
    data: { name: "Sam Taylor", email: "sam@example.test", password: "portfolio-screens", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    headers: { Origin: BASE },
  });
  if (!res.ok()) throw new Error(`Could not register: ${res.status()}`);
}

async function signIn(context: BrowserContext, who: string) {
  const res = await context.request.post(`${BASE}/api/auth/login`, {
    data: { email: `${who}@demo.taskflow.test`, password: PASSWORD },
    headers: { Origin: BASE },
  });
  if (!res.ok()) throw new Error(`Could not sign in as ${who}: ${res.status()}`);
}

/** Waits until the app has loaded its data and settled, so no skeletons or spinners show. */
async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForFunction(() => !document.querySelector(".skeleton"), null, { timeout: 15000 }).catch(() => {});
  // Inside the app: wait until the sync indicator settles, so it shows a tick, not a spinner.
  await page.waitForFunction(() => document.querySelector('[data-testid="sync-status"]')?.getAttribute("data-state") !== "syncing", null, { timeout: 15000 }).catch(() => {});
  // Fonts and chart animations.
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1200);
}

const browser = await chromium.launch();
mkdirSync(OUT, { recursive: true });
mkdirSync(PUBLIC_OUT, { recursive: true });
freshDatabase();
const server = await startServer();
try {
  for (const shot of SHOTS) {
    if (only.length && !only.some((o) => shot.file.includes(o))) continue;
    const context = await browser.newContext({
      viewport: shot.mobile ? { width: 390, height: 844 } : VIEWPORT,
      deviceScaleFactor: shot.mobile ? 2 : 1,
      isMobile: !!shot.mobile,
      hasTouch: !!shot.mobile,
      colorScheme: "dark",
      locale: "en-US",
      reducedMotion: "reduce",
    });
    if (shot.as) await signIn(context, shot.as);
    if (shot.newUser) await register(context);
    const page = await context.newPage();
    const res = await page.goto(BASE + shot.path);
    if (!res || res.status() >= 400) throw new Error(`${shot.path} returned ${res?.status()}`);
    await settle(page);
    if (shot.prepare) {
      await shot.prepare(page);
      await settle(page);
    }
    // Toasts (e.g. "back online") are transient and not part of the page.
    await page.addStyleTag({ content: "[data-sonner-toaster]{display:none!important}" });
    const file = path.join(OUT, `${shot.file}.png`);
    await page.screenshot({ path: file });
    if (shot.publish) copyFileSync(file, path.join(PUBLIC_OUT, `${shot.file.replace(/^\d+-/, "")}.png`));
    console.log(`${file}  ${Math.round(statSync(file).size / 1024)} KB`);
    await context.close();
  }
} finally {
  await browser.close();
  stopServer(server);
}
