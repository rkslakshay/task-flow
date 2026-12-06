import { defineConfig } from "vitest/config";
import path from "node:path";

/**
 * Opt-in integration tests against a REAL, disposable Turso database (`npm run test:remote`).
 * They refuse to run unless .env.remote-test names a database marked as disposable (tests/remote/guard.ts).
 * `npm test` never includes them.
 */
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["tests/remote/**/*.test.ts"],
    environment: "node",
    testTimeout: 180000,
    hookTimeout: 180000,
    fileParallelism: false,
    sequence: { concurrent: false },
  },
});
