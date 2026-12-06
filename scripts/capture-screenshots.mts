/**
 * Captures the portfolio screenshots from the real app, signed in as the demo personas.
 *
 * Safe by construction: it never opens data/taskflow.db, data/portfolio.db or anything in
 * backups/. Each run creates its own temporary folder outside the repository, seeds a brand-new
 * SQLite database there, starts its own production server on a free port, and afterwards stops
 * that server and deletes the folder. See scripts/screenshot-safety.mts for the checks.
 *
 * It writes
 *   portfolio/screenshots/*.png   all 15 images, for the portfolio and README
 *   public/screens/*.png          nine of them again, shown on the landing page
 *
 * The landing page (01) is captured last, after the dashboard image it embeds is refreshed.
 * Every process it starts runs on UTC at 10:00 today (the date is real; the time of day is
 * fixed), so the dashboard, Day Planner and recent activity look the same whenever it runs.
 *
 * Usage: npm run build && npm run screenshots
 *        npm run screenshots -- calendar      (only files whose name contains "calendar")
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type BrowserContext, type Page } from "@playwright/test";
import { DEMO_PASSWORD } from "../src/lib/demo-accounts";
import { assertDisposableDatabase, createWorkDir, isolatedEnv, isWorkDir, REPO_ROOT } from "./screenshot-safety.mjs";

const OUT = path.join(REPO_ROOT, "portfolio/screenshots");
const PUBLIC_OUT = path.join(REPO_ROOT, "public/screens");
const VIEWPORT = { width: 1440, height: 900 };
/** Fixed for every process the capture starts, so nothing depends on the machine's settings. */
const TIMEZONE = "UTC";
const CAPTURE_HOUR = 10;

type Shot = {
  file: string;
  path: string;
  /** A demo persona, by the first part of its demo address. */
  as?: string;
  /** Signs up a brand-new ordinary account instead, to show the first-run experience. */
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
  {
    file: "07-day-planner",
    path: "/planner",
    as: "daniel",
    publish: true,
    // Tomorrow is a full working day whatever the time, and the shared demo shows it as a preview.
    prepare: async (page) => {
      await page.getByRole("tab", { name: "Tomorrow" }).click();
      await page.getByTestId("plan-preview").waitFor();
    },
  },
  { file: "08-focus", path: "/focus", as: "aisha", publish: true },
  { file: "09-habits", path: "/habits", as: "elena", publish: true },
  { file: "10-goals", path: "/goals", as: "elena", publish: true },
  { file: "11-analytics", path: "/analytics", as: "ben", publish: true },
  { file: "12-mobile-dashboard", path: "/", as: "elena", mobile: true },
  { file: "13-first-run-onboarding", path: "/", newUser: true },
  { file: "14-inbox", path: "/inbox", as: "ben" },
  { file: "15-settings", path: "/settings", as: "ben" },
];

/** The landing page embeds public/screens images, so it goes after every published shot. */
const ORDER = [...SHOTS.filter((s) => s.publish), ...SHOTS.filter((s) => !s.publish && s.file !== "01-landing"), ...SHOTS.filter((s) => s.file === "01-landing")];

const only = process.argv.slice(2);
const selected = ORDER.filter((shot) => !only.length || only.some((o) => shot.file.includes(o)));
if (!selected.length) {
  console.error(`No screenshot matches ${only.join(", ")}.`);
  process.exit(1);
}
if (!existsSync(path.join(REPO_ROOT, ".next/BUILD_ID"))) {
  console.error("No production build found. Run `npm run build` first.");
  process.exit(1);
}

/** Today (UTC) at 10:00, and how far every started process's clock is shifted to reach it. */
const realStart = Date.now();
const today = new Date(realStart);
const captureTime = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), CAPTURE_HOUR);
const clockOffset = captureTime - realStart;

/** A port nothing is listening on, chosen by the operating system. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(0, () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

let workDir: string;
try {
  workDir = createWorkDir(process.env.SCREENSHOTS_TMP_ROOT || undefined);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
const dbFile = path.join(workDir, "screens.db");
const DB = `file:${dbFile.replace(/\\/g, "/")}`;
let server: ChildProcess | null = null;
let serverLog = "";
let cleanedUp = false;

function childEnv(extra: Record<string, string> = {}, { beforeSeed = false } = {}) {
  assertDisposableDatabase(DB, workDir, { mustBeNew: beforeSeed });
  const env = isolatedEnv(process.env, {
    DATABASE_URL: DB,
    TZ: TIMEZONE,
    NODE_OPTIONS: `--import ${pathToFileURL(path.join(REPO_ROOT, "scripts/screenshot-clock.mjs")).href}`,
    TASKFLOW_SCREENSHOT_CLOCK_OFFSET_MS: String(clockOffset),
    ...extra,
  });
  if (env.DATABASE_URL !== DB) throw new Error("Refusing: the child environment does not point at the screenshot database.");
  return env;
}

function seed() {
  const env = childEnv({}, { beforeSeed: true });
  const res = spawnSync(process.execPath, [path.join(REPO_ROOT, "node_modules/tsx/dist/cli.mjs"), "scripts/seed.mts"], { cwd: REPO_ROOT, env, stdio: "inherit" });
  if (res.status !== 0) throw new Error("Seeding the screenshot database failed.");
  if (!existsSync(dbFile)) throw new Error("The seed did not create the screenshot database where expected.");
}

async function startServer(port: number) {
  const base = `http://localhost:${port}`;
  const env = childEnv({ TASKFLOW_DEMO_MODE: "on" });
  server = spawn(process.execPath, [path.join(REPO_ROOT, "node_modules/next/dist/bin/next"), "start", "-p", String(port)], { cwd: REPO_ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout?.on("data", (d) => (serverLog += d));
  server.stderr?.on("data", (d) => (serverLog += d));
  for (let i = 0; i < 120; i++) {
    if (server.exitCode !== null) throw new Error(`The server exited early:\n${serverLog}`);
    try {
      if ((await fetch(`${base}/login`)).ok) return base;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("The server did not start.");
}

/** Confirms, from the server's own log, that it opened the screenshot database and nothing else. */
function assertServerDatabase() {
  const used = [...serverLog.matchAll(/\[taskflow\] database: (.+)/g)].map((m) => m[1].trim());
  const expected = `local SQLite ${dbFile.replace(/\\/g, "/")}`;
  if (!used.length || used.some((u) => u !== expected)) {
    throw new Error(`The server did not report the screenshot database (expected "${expected}", got ${JSON.stringify(used)}).`);
  }
}

function stopServer() {
  const s = server;
  server = null;
  if (!s?.pid || s.exitCode !== null) return;
  // Only the server this script started, and its own child processes.
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(s.pid), "/T", "/F"], { stdio: "ignore" });
  else s.kill("SIGTERM");
}

function cleanUp() {
  if (cleanedUp) return;
  cleanedUp = true;
  stopServer();
  if (isWorkDir(workDir)) rmSync(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
process.once("SIGINT", () => {
  cleanUp();
  process.exit(130);
});

async function newContext(browser: Awaited<ReturnType<typeof chromium.launch>>, shot: Shot) {
  const context = await browser.newContext({
    viewport: shot.mobile ? { width: 390, height: 844 } : VIEWPORT,
    deviceScaleFactor: shot.mobile ? 2 : 1,
    isMobile: !!shot.mobile,
    hasTouch: !!shot.mobile,
    colorScheme: "light",
    locale: "en-US",
    timezoneId: TIMEZONE,
    reducedMotion: "reduce",
  });
  // The page sees the same shifted clock as the seed and the server.
  await context.clock.install({ time: Date.now() + clockOffset });
  // The image optimiser keeps old versions of the landing images for hours, so the landing page
  // could show a stale dashboard. Serve the files just written instead, as a fresh deploy would.
  await context.route(/\/_next\/image\?/, (route) => {
    const src = new URL(route.request().url()).searchParams.get("url") ?? "";
    const name = /^\/screens\/([a-z-]+\.png)$/.exec(src)?.[1];
    if (!name) return route.continue();
    return route.fulfill({ status: 200, contentType: "image/png", body: readFileSync(path.join(PUBLIC_OUT, name)) });
  });
  return context;
}

async function register(base: string, context: BrowserContext) {
  const res = await context.request.post(`${base}/api/auth/register`, {
    data: { name: "Sam Taylor", email: "sam@example.test", password: "portfolio-screens", timezone: TIMEZONE },
    headers: { Origin: base },
  });
  if (!res.ok()) throw new Error(`Could not register: ${res.status()}`);
}

async function signIn(base: string, context: BrowserContext, who: string) {
  const res = await context.request.post(`${base}/api/auth/login`, {
    data: { email: `${who}@demo.taskflow.test`, password: DEMO_PASSWORD },
    headers: { Origin: base },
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

let failed = false;
try {
  console.log(`Screenshot database: ${dbFile} (temporary, deleted afterwards)`);
  console.log(`Capture clock: ${new Date(captureTime).toISOString()} (${TIMEZONE})`);
  seed();
  const base = await startServer(await freePort());
  mkdirSync(OUT, { recursive: true });
  mkdirSync(PUBLIC_OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    for (const shot of selected) {
      const context = await newContext(browser, shot);
      if (shot.as) await signIn(base, context, shot.as);
      if (shot.newUser) await register(base, context);
      const page = await context.newPage();
      const res = await page.goto(base + shot.path);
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
      console.log(`${path.relative(REPO_ROOT, file)}  ${Math.round(statSync(file).size / 1024)} KB`);
      await context.close();
      assertServerDatabase();
    }
  } finally {
    await browser.close();
  }
  for (const shot of selected.filter((s) => s.publish)) {
    const a = readFileSync(path.join(OUT, `${shot.file}.png`));
    const b = readFileSync(path.join(PUBLIC_OUT, `${shot.file.replace(/^\d+-/, "")}.png`));
    if (!a.equals(b)) throw new Error(`public/screens copy of ${shot.file} differs from the portfolio image.`);
  }
} catch (err) {
  failed = true;
  console.error((err as Error).message);
  if (serverLog) console.error(`Server output (last lines):\n${serverLog.split("\n").slice(-25).join("\n")}`);
} finally {
  cleanUp();
}
console.log(failed ? "Screenshot capture failed; the temporary database was removed." : `Done. The temporary database was removed.`);
process.exit(failed ? 1 : 0);
