import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

/**
 * End-to-end tests run against a real production build with its own throwaway
 * database, so they exercise what users get and never touch real data.
 */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 45000,
  expect: { timeout: 8000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    timezoneId: "America/New_York",
    locale: "en-US",
    permissions: [],
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 860 } }, testIgnore: /mobile.*\.spec/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile.*\.spec/ },
    { name: "firefox", use: { ...devices["Desktop Firefox"], viewport: { width: 1360, height: 860 } }, testMatch: /(app|polish)\.spec/ },
    // Playwright's WebKit build for Windows runs far slower than Safari, so its waits are longer.
    { name: "webkit", use: { ...devices["Desktop Safari"], viewport: { width: 1360, height: 860 } }, testMatch: /(app|polish)\.spec/, timeout: 90000, expect: { timeout: 20000 } },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 120000,
    env: { DATABASE_URL: "file:./data/e2e-test.db" },
  },
});
