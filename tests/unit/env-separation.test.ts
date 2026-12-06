import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadEnvConfig } from "@next/env";
import { afterAll, describe, expect, it } from "vitest";
import { databaseUrl, isLocalDatabase } from "@/db";
import { checkDisposableTarget, loadDisposableTarget, REMOTE_TEST_ENV_FILE } from "../remote/guard";

/**
 * Local development uses SQLite unless something says otherwise, and keeping a disposable test
 * database configured never says otherwise. Everything here happens in a temporary folder with
 * made-up values; no database is opened.
 */
const dir = mkdtempSync(path.join(tmpdir(), "taskflow-env-"));
const FAKE_HOST = "taskflow-disposable-example.aws-ap-south-1.turso.io";
const remoteTestFile = [`DATABASE_URL=libsql://${FAKE_HOST}`, "DATABASE_AUTH_TOKEN=not-a-real-token", `TASKFLOW_DISPOSABLE_DB_HOST=${FAKE_HOST}`].join("\n");
writeFileSync(path.join(dir, REMOTE_TEST_ENV_FILE), remoteTestFile);

afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** What Next.js itself would load for `next dev` (dev = true) or `next build`/`next start`. */
function nextLoads(dev: boolean) {
  const saved = { ...process.env };
  try {
    delete process.env.DATABASE_URL;
    // Vitest runs with NODE_ENV=test, in which Next.js skips .env.local altogether; use the real modes.
    (process.env as Record<string, string>).NODE_ENV = dev ? "development" : "production";
    const { loadedEnvFiles, combinedEnv } = loadEnvConfig(dir, dev, { info: () => {}, error: () => {} }, true);
    return { files: loadedEnvFiles.map((f) => f.path), url: combinedEnv.DATABASE_URL };
  } finally {
    process.env = saved;
  }
}

describe("which database local development uses", () => {
  it("is the local SQLite file when DATABASE_URL is unset", () => {
    const saved = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      expect(databaseUrl()).toBe("file:./data/taskflow.db");
      expect(isLocalDatabase(databaseUrl())).toBe(true);
    } finally {
      if (saved !== undefined) process.env.DATABASE_URL = saved;
    }
  });

  it("Next.js never loads .env.remote-test, for dev or for build/start", () => {
    for (const dev of [true, false]) {
      const loaded = nextLoads(dev);
      expect(loaded.files, `dev=${dev}`).not.toContain(REMOTE_TEST_ENV_FILE);
      expect(loaded.url, `dev=${dev}`).toBeUndefined();
    }
  });

  it("whereas the same settings in .env.local WOULD be loaded (why they were moved)", () => {
    writeFileSync(path.join(dir, ".env.local"), remoteTestFile);
    try {
      expect(nextLoads(true).url).toBe(`libsql://${FAKE_HOST}`);
      expect(nextLoads(false).url).toBe(`libsql://${FAKE_HOST}`);
    } finally {
      rmSync(path.join(dir, ".env.local"));
    }
  });

  it("the remote-test file is Git-ignored like every other env file except the example", () => {
    const ignore = readFileSync(path.resolve(".gitignore"), "utf8");
    expect(ignore).toMatch(/^\.env\.\*$/m);
    expect(ignore).toMatch(/^!\.env\.example$/m);
  });
});

describe("the remote-test guard", () => {
  const good = { DATABASE_URL: `libsql://${FAKE_HOST}`, DATABASE_AUTH_TOKEN: "x", TASKFLOW_DISPOSABLE_DB_HOST: FAKE_HOST };

  it("reads .env.remote-test by default, and only when a remote test asks for it", () => {
    expect(loadDisposableTarget(path.join(dir, REMOTE_TEST_ENV_FILE)).host).toBe(FAKE_HOST);
    expect(() => loadDisposableTarget(path.join(dir, "missing-file"))).toThrow(REMOTE_TEST_ENV_FILE);
    // Loading it never leaks into the process environment.
    expect(process.env.DATABASE_AUTH_TOKEN).toBeUndefined();
  });

  it("accepts only a remote, explicitly confirmed, disposable database", () => {
    expect(checkDisposableTarget(good).host).toBe(FAKE_HOST);
    expect(() => checkDisposableTarget({ ...good, DATABASE_URL: "file:./data/taskflow.db" })).toThrow(/not a remote/);
    expect(() => checkDisposableTarget({ ...good, DATABASE_AUTH_TOKEN: "" })).toThrow(/DATABASE_AUTH_TOKEN/);
    expect(() => checkDisposableTarget({ ...good, TASKFLOW_DISPOSABLE_DB_HOST: undefined })).toThrow(/does not match/);
    expect(() => checkDisposableTarget({ ...good, TASKFLOW_DISPOSABLE_DB_HOST: "other.turso.io" })).toThrow(/does not match/);
  });

  it("refuses a production database even when the confirmation matches", () => {
    for (const host of ["taskflow-production-example.turso.io", "taskflow-prod-test.turso.io", "taskflow-example.turso.io"]) {
      expect(() => checkDisposableTarget({ DATABASE_URL: `libsql://${host}`, DATABASE_AUTH_TOKEN: "x", TASKFLOW_DISPOSABLE_DB_HOST: host }), host).toThrow(/Refusing/);
    }
  });

  it("never puts the token in an error message", () => {
    const secret = "secret-token-value";
    for (const env of [{ ...good, DATABASE_AUTH_TOKEN: secret, TASKFLOW_DISPOSABLE_DB_HOST: "wrong" }, { ...good, DATABASE_AUTH_TOKEN: secret, DATABASE_URL: "libsql://taskflow-prod.turso.io", TASKFLOW_DISPOSABLE_DB_HOST: "taskflow-prod.turso.io" }]) {
      try {
        checkDisposableTarget(env);
      } catch (err) {
        expect((err as Error).message).not.toContain(secret);
      }
    }
  });
});

describe("Vercel configuration", () => {
  const config = JSON.parse(readFileSync(path.resolve("vercel.json"), "utf8"));

  it("runs functions in Mumbai, next to the database", () => {
    expect(config.regions).toEqual(["bom1"]);
  });

  it("does not deploy automatically on push", () => {
    expect(config.git).toEqual({ deploymentEnabled: false });
  });

  it("sets nothing else", () => {
    expect(Object.keys(config).sort()).toEqual(["$schema", "git", "regions"]);
  });
});
