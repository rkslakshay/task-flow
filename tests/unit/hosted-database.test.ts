import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DatabaseConfigError, databaseUrl, hostedDatabaseProblem, isHostedRuntime, LOCAL_DATABASE_URL } from "@/db";
import { registrationMode } from "@/lib/server/registration";

/**
 * A hosted copy must never fall back to, or run on, a local SQLite file: on a serverless host
 * that file lives on a temporary disk and every write would quietly vanish. Locally, nothing
 * changes. No database is opened here: the libSQL client is mocked wherever getDb runs, and the
 * hosts below are reserved `.invalid` names that never resolve.
 */
const VERCEL_PROD = { VERCEL: "1", VERCEL_ENV: "production" };
const SECRET_TOKEN = "tok-never-show-me";
const SECRET_HOST = "secret-host-name.invalid";

describe("detecting a hosted deployment", () => {
  it.each([
    [{}, false],
    [{ NODE_ENV: "production" }, false], // npm start, the browser tests and the screenshot server
    [VERCEL_PROD, true],
    [{ VERCEL: "1", VERCEL_ENV: "preview" }, true],
    [{ VERCEL: "1" }, true], // unsure means hosted: fail closed
    [{ VERCEL: "1", VERCEL_ENV: "development" }, false], // vercel dev, or pulled development settings
    [{ VERCEL: "" }, false],
    [{ TASKFLOW_HOSTED: "1" }, true],
    [{ TASKFLOW_HOSTED: "on" }, true],
    [{ TASKFLOW_HOSTED: " TRUE " }, true],
    [{ TASKFLOW_HOSTED: "0" }, false],
    [{ TASKFLOW_HOSTED: "off" }, false],
  ])("%j → hosted: %s", (env, hosted) => {
    expect(isHostedRuntime(env)).toBe(hosted);
  });
});

describe("local development", () => {
  it("uses the local SQLite file when DATABASE_URL is unset or blank, as before", () => {
    expect(databaseUrl({})).toBe(LOCAL_DATABASE_URL);
    expect(databaseUrl({ DATABASE_URL: "" })).toBe(LOCAL_DATABASE_URL);
    expect(databaseUrl({ DATABASE_URL: "   " })).toBe(LOCAL_DATABASE_URL);
    expect(LOCAL_DATABASE_URL).toBe("file:./data/taskflow.db");
  });

  it("uses whatever DATABASE_URL says, local or remote", () => {
    expect(databaseUrl({ DATABASE_URL: "file:./data/e2e-test.db" })).toBe("file:./data/e2e-test.db");
    expect(databaseUrl({ DATABASE_URL: ":memory:" })).toBe(":memory:");
    expect(databaseUrl({ DATABASE_URL: "libsql://db.example.invalid" })).toBe("libsql://db.example.invalid");
    // A production build run locally (npm start, tests, screenshots) is still local.
    expect(databaseUrl({ NODE_ENV: "production", DATABASE_URL: "file:./data/e2e-test.db" })).toBe("file:./data/e2e-test.db");
    expect(registrationMode({ DATABASE_URL: "file:./x.db" })).toBe("open");
  });
});

describe("a valid hosted configuration", () => {
  it.each(["libsql://db.example.invalid", "https://db.example.invalid", "wss://db.example.invalid", `libsql://db.example.invalid?authToken=${SECRET_TOKEN}`, "  libsql://db.example.invalid  "])(
    "accepts %s",
    (url) => {
      expect(hostedDatabaseProblem(url)).toBeNull();
      expect(databaseUrl({ ...VERCEL_PROD, DATABASE_URL: url })).toBe(url.trim());
      expect(databaseUrl({ TASKFLOW_HOSTED: "1", DATABASE_URL: url })).toBe(url.trim());
    },
  );

  it("keeps registration closed by default", () => {
    expect(registrationMode({ ...VERCEL_PROD, DATABASE_URL: "libsql://db.example.invalid" })).toBe("closed");
  });
});

describe("a missing or invalid hosted configuration fails closed", () => {
  const bad: [string, string | undefined, RegExp][] = [
    ["missing", undefined, /not set/],
    ["empty", "", /not set/],
    ["blank", "   ", /not set/],
    ["the default local file", LOCAL_DATABASE_URL, /local SQLite/],
    ["another local file", "file:/tmp/hosted.db", /local SQLite/],
    ["in memory", ":memory:", /local SQLite/],
    ["not a URL", "db.example.invalid", /not a valid/],
    ["garbage", "libsql//:%%%", /not a valid/],
    ["unencrypted http", `http://${SECRET_HOST}?authToken=${SECRET_TOKEN}`, /encrypted/],
    ["unencrypted ws", `ws://${SECRET_HOST}`, /encrypted/],
    ["another kind of database", `postgres://user:${SECRET_TOKEN}@${SECRET_HOST}/db`, /encrypted/],
    ["encryption turned off", `libsql://${SECRET_HOST}?tls=0&authToken=${SECRET_TOKEN}`, /tls=0/],
    ["no host", "libsql:///only-a-path", /no host|not a valid/],
  ];

  it.each(bad)("refuses %s", (_name, url, reason) => {
    for (const hosted of [VERCEL_PROD, { VERCEL: "1", VERCEL_ENV: "preview" }, { TASKFLOW_HOSTED: "on" }]) {
      let err: unknown;
      try {
        databaseUrl({ ...hosted, DATABASE_URL: url });
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(DatabaseConfigError);
      const message = (err as Error).message;
      expect(message).toMatch(reason);
      expect(message).toContain("never falls back to a local SQLite file");
      // Nothing of the configured value is repeated.
      for (const secret of [SECRET_TOKEN, SECRET_HOST, "user:", "only-a-path", "/tmp/hosted.db"]) expect(message).not.toContain(secret);
    }
    // The same refusal reaches the registration page and API, instead of "open".
    expect(() => registrationMode({ ...VERCEL_PROD, DATABASE_URL: url })).toThrow(DatabaseConfigError);
  });
});

describe("the server's database connection", () => {
  const saved = { ...process.env };
  afterEach(() => {
    for (const k of ["VERCEL", "VERCEL_ENV", "TASKFLOW_HOSTED", "DATABASE_URL", "DATABASE_AUTH_TOKEN"]) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    vi.doUnmock("@libsql/client");
    vi.doUnmock("@libsql/client/web");
    vi.restoreAllMocks();
  });

  async function connectWith(env: Record<string, string | undefined>) {
    vi.resetModules();
    for (const [k, v] of Object.entries(env)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    // Any client that would be opened is recorded instead; nothing real is ever opened.
    const opened: string[] = [];
    const fake = (config: { url: string }) => {
      opened.push(config.url);
      throw new Error("test: client creation is mocked");
    };
    vi.doMock("@libsql/client", () => ({ createClient: fake }));
    vi.doMock("@libsql/client/web", () => ({ createClient: fake }));
    const logs: string[] = [];
    for (const level of ["info", "error", "warn", "log"] as const) vi.spyOn(console, level).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(" ")));
    // Refuse to go on unless the mock is really in place, so no test can ever open a real file.
    const [local, web] = await Promise.all([import("@libsql/client"), import("@libsql/client/web")]);
    if (local.createClient !== (fake as unknown) || web.createClient !== (fake as unknown)) throw new Error("libSQL client mock not applied");
    const { getDb } = await import("@/db");
    const result = await getDb().then(
      () => null,
      (e: unknown) => e,
    );
    return { result, opened, logs };
  }

  it("hosted with no DATABASE_URL: refuses before opening anything, local file included", async () => {
    const { result, opened, logs } = await connectWith({ ...VERCEL_PROD, DATABASE_URL: undefined, DATABASE_AUTH_TOKEN: SECRET_TOKEN });
    expect((result as Error).name).toBe("DatabaseConfigError"); // a fresh module instance, so compare by name
    expect(opened).toEqual([]);
    expect(logs.join("\n")).not.toContain(SECRET_TOKEN);
  });

  it("hosted with a local file: refuses before opening anything", async () => {
    const { result, opened } = await connectWith({ TASKFLOW_HOSTED: "1", DATABASE_URL: `file:${path.join(os.tmpdir(), "taskflow-hosted-test-never-created.db").replace(/\\/g, "/")}` });
    expect((result as Error).name).toBe("DatabaseConfigError"); // a fresh module instance, so compare by name
    expect(opened).toEqual([]);
  });

  it("hosted with a valid remote URL: goes to that remote database only, and logs its host, never the token", async () => {
    const { opened, logs } = await connectWith({ ...VERCEL_PROD, DATABASE_URL: `libsql://${SECRET_HOST}`, DATABASE_AUTH_TOKEN: SECRET_TOKEN });
    expect(opened).toEqual([`libsql://${SECRET_HOST}`]);
    expect(logs.join("\n")).not.toContain(SECRET_TOKEN);
  });
});
