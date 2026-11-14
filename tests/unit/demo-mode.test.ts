import { afterEach, describe, expect, it } from "vitest";
import { DEMO_ACCOUNTS, isDemoEmail } from "@/lib/demo-accounts";
import { demoModeEnabled, isLoopbackHost } from "@/lib/server/demo-mode";

describe("local demo mode", () => {
  const original = process.env.TASKFLOW_DEMO_MODE;
  afterEach(() => {
    if (original === undefined) delete process.env.TASKFLOW_DEMO_MODE;
    else process.env.TASKFLOW_DEMO_MODE = original;
  });

  it("recognises only this computer's addresses as local", () => {
    for (const host of ["localhost", "localhost:3000", "127.0.0.1:3100", "127.4.5.6", "[::1]:3000", "taskflow.localhost:3000", "LOCALHOST"]) {
      expect(isLoopbackHost(host), host).toBe(true);
    }
    for (const host of [null, "", "example.com", "192.168.1.20:3000", "10.0.0.5", "localhost.example.com", "127.0.0.1.nip.io", "[2001:db8::1]:3000", "my-localhost.dev"]) {
      expect(isLoopbackHost(host), String(host)).toBe(false);
    }
  });

  it("defaults to local-only, and can be forced on or off", () => {
    delete process.env.TASKFLOW_DEMO_MODE;
    expect(demoModeEnabled("localhost:3000")).toBe(true);
    expect(demoModeEnabled("taskflow.example.com")).toBe(false);

    process.env.TASKFLOW_DEMO_MODE = "off";
    expect(demoModeEnabled("localhost:3000")).toBe(false);

    process.env.TASKFLOW_DEMO_MODE = "on";
    expect(demoModeEnabled("taskflow.example.com")).toBe(true);
  });

  it("treats only the five seeded addresses as demo accounts", () => {
    expect(DEMO_ACCOUNTS).toHaveLength(5);
    expect(new Set(DEMO_ACCOUNTS.map((a) => a.email)).size).toBe(5);
    expect(isDemoEmail(" Aisha@demo.taskflow.test ")).toBe(true);
    expect(isDemoEmail("aisha@demo.taskflow.test.evil.com")).toBe(false);
    expect(isDemoEmail("someone@example.com")).toBe(false);
  });
});
