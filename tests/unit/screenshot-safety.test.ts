import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { assertDisposableDatabase, createWorkDir, isolatedEnv, isWorkDir, REPO_ROOT } from "../../scripts/screenshot-safety.mjs";

/**
 * `npm run screenshots` seeds and serves a database. These checks prove it can only ever be a
 * brand-new file in the capture's own temporary folder. No database is opened here: the guard
 * looks at paths only, and the protected files are never read or touched.
 */
const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});
const work = () => {
  const d = createWorkDir();
  made.push(d);
  return d;
};
const fileUrl = (p: string) => `file:${p.replace(/\\/g, "/")}`;

describe("the screenshot database guard", () => {
  it("accepts only a new file inside the capture's own temporary folder", () => {
    const dir = work();
    expect(isWorkDir(dir)).toBe(true);
    expect(path.resolve(dir).toLowerCase().startsWith(path.resolve(REPO_ROOT).toLowerCase() + path.sep)).toBe(false);
    expect(assertDisposableDatabase(fileUrl(path.join(dir, "screens.db")), dir)).toBe(path.join(dir, "screens.db"));
  });

  it.each([
    ["the main database", "file:./data/taskflow.db"],
    ["the portfolio database", "file:./data/portfolio.db"],
    ["the portfolio database, absolute", fileUrl(path.join(REPO_ROOT, "data", "portfolio.db"))],
    ["the main database, absolute", fileUrl(path.join(REPO_ROOT, "data", "taskflow.db"))],
    ["a WAL file", fileUrl(path.join(REPO_ROOT, "data", "taskflow.db-wal"))],
    ["anything in backups", fileUrl(path.join(REPO_ROOT, "backups", "screens.db"))],
    ["anything else in the repository", "file:./screens.db"],
  ])("refuses %s", (_name, url) => {
    expect(() => assertDisposableDatabase(url, work())).toThrow(/Refusing/);
  });

  it("refuses a missing, remote or credentialled database", () => {
    const dir = work();
    for (const url of [undefined, "", "   ", "libsql://screens.invalid", "https://screens.invalid", `${fileUrl(path.join(dir, "a.db"))}?authToken=x`]) {
      expect(() => assertDisposableDatabase(url, dir)).toThrow(/Refusing/);
    }
  });

  it("refuses a file outside its folder, or one that already exists", () => {
    const dir = work();
    const other = mkdtempSync(path.join(os.tmpdir(), "not-a-capture-"));
    made.push(other);
    expect(() => assertDisposableDatabase(fileUrl(path.join(other, "screens.db")), dir)).toThrow(/temporary folder/);
    expect(() => assertDisposableDatabase(fileUrl(path.join(dir, "screens.db")), other)).toThrow(/temporary folder/);
    writeFileSync(path.join(dir, "old.db-wal"), "");
    expect(() => assertDisposableDatabase(fileUrl(path.join(dir, "old.db")), dir)).toThrow(/already exists/);
    // Once seeded, only the location is re-checked; protected paths are still refused.
    expect(assertDisposableDatabase(fileUrl(path.join(dir, "old.db")), dir, { mustBeNew: false })).toBe(path.join(dir, "old.db"));
    expect(() => assertDisposableDatabase("file:./data/portfolio.db", dir, { mustBeNew: false })).toThrow(/Refusing/);
  });

  it("never creates its folder inside the repository, data/ or backups/", () => {
    const before = readdirSync(path.join(REPO_ROOT, "data"));
    for (const root of [REPO_ROOT, path.join(REPO_ROOT, "data"), path.join(REPO_ROOT, "backups"), "", "  "]) {
      expect(() => createWorkDir(root)).toThrow(/Refusing/);
    }
    expect(readdirSync(path.join(REPO_ROOT, "data"))).toEqual(before);
    expect(isWorkDir(path.join(REPO_ROOT, "data", "taskflow-screens-x"))).toBe(false);
  });

  it("starts processes without any inherited database settings or credentials", () => {
    const env = isolatedEnv(
      { PATH: "p", DATABASE_URL: "libsql://prod.invalid", DATABASE_AUTH_TOKEN: "secret", TURSO_AUTH_TOKEN: "secret", TASKFLOW_REGISTRATION: "closed", NODE_OPTIONS: "--require x" },
      { DATABASE_URL: "file:/tmp/taskflow-screens-1/screens.db" },
    );
    expect(env).toEqual({ PATH: "p", DATABASE_AUTH_TOKEN: "", DATABASE_URL: "file:/tmp/taskflow-screens-1/screens.db" });
  });

  it("the capture script uses the guard and no fixed database path", () => {
    const source = readFileSync(path.join(REPO_ROOT, "scripts/capture-screenshots.mts"), "utf8");
    // No database path written into the code (the header comment names them only to say they are never used).
    expect(source).not.toMatch(/["'`](file:)?(\.\/)?data\/(taskflow|portfolio)\.db/);
    expect(source).not.toMatch(/rmSync\([^)]*data/);
    expect(source).toContain("assertDisposableDatabase(DB, workDir, { mustBeNew: beforeSeed })");
    expect(source).toContain("childEnv({}, { beforeSeed: true })");
    expect(source).toContain("createWorkDir(");
    expect(existsSync(path.join(REPO_ROOT, "scripts/screenshot-clock.mjs"))).toBe(true);
  });
});
