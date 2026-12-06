import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The browser-side success contract: a success toast (and any Undo it offers) appears only when
 * the change was actually applied. Runs the real actions and sync store against an in-memory
 * account. Toasts are recorded, storage is in memory and the server is a stub: no database.
 */
const toasts = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toasts }));
vi.mock("idb-keyval", () => ({ get: async () => undefined, set: async () => undefined, del: async () => undefined }));

const memory = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
});
vi.stubGlobal("location", { pathname: "/tasks", assign: () => {} });
// The server accepts every queued change; reads report "unchanged".
vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
  if (String(url).startsWith("/api/commands")) {
    const { commands } = JSON.parse(init?.body ?? "{}") as { commands: unknown[] };
    return new Response(JSON.stringify({ results: commands.map(() => ({ ok: true })), activity: [] }));
  }
  return new Response(JSON.stringify({ unchanged: true, version: 0 }));
});

const { useStore, getData, READ_ONLY_NOTICE } = await import("@/lib/client/store");
const actions = await import("@/lib/client/actions");
const { useFocus } = await import("@/lib/client/focus-store");
const { newTask } = await import("@/lib/commands");
const { DEFAULT_SETTINGS } = await import("@/lib/types");
type AppData = import("@/lib/types").AppData;
type Task = import("@/lib/types").Task;

const NOW = new Date("2026-12-05T10:00:00.000Z");
const task = (title: string, extra: Partial<Task> = {}) => newTask({ id: crypto.randomUUID(), title, createdAt: NOW.toISOString(), ...extra });

function load(tasks: Task[], readOnly: boolean) {
  const data: AppData = {
    version: 0,
    user: { id: "u1", email: readOnly ? "ben@demo.taskflow.test" : "me@example.test", name: "Someone", settings: { ...DEFAULT_SETTINGS }, createdAt: NOW.toISOString(), ...(readOnly ? { readOnly: true } : {}) },
    projects: [], categories: [], labels: [], tasks, habits: [], habitLogs: [], focusSessions: [], goals: [], notifications: [], activity: [],
  };
  useStore.setState({ snapshot: data, pending: [], view: data, loaded: true });
}

const titles = () => getData().tasks.map((t) => t.title);
const successTexts = () => toasts.success.mock.calls.map((c) => String(c[0]));
const offeredUndo = () => toasts.success.mock.calls.some((c) => (c[1] as { action?: { label?: string } } | undefined)?.action?.label === "Undo");

beforeEach(() => {
  vi.clearAllMocks();
  memory.clear();
  // The read-only notice is throttled to one per 4 s; each test starts well past the last.
  vi.setSystemTime(new Date(Date.now() + 60_000));
});

describe("in a shared demo account (read-only)", () => {
  it("deleting shows no success toast, offers no Undo, explains why, and changes nothing", () => {
    const t = task("Keep me");
    load([t], true);
    actions.deleteTasks([t.id]);
    expect(toasts.success).not.toHaveBeenCalled();
    expect(offeredUndo()).toBe(false);
    expect(toasts.info).toHaveBeenCalledWith(READ_ONLY_NOTICE, expect.anything());
    expect(titles()).toEqual(["Keep me"]);
    expect(useStore.getState().pending).toEqual([]);
  });

  it("completing shows no success toast and the task stays open", () => {
    const t = task("Open task");
    load([t], true);
    actions.toggleDone(t);
    expect(toasts.success).not.toHaveBeenCalled();
    expect(getData().tasks[0].status).toBe("todo");
  });

  it("completing a recurring task never says the next occurrence was scheduled", () => {
    const t = task("Daily standup", { dueAt: NOW.toISOString(), recurrence: { freq: "daily", interval: 1 } as Task["recurrence"] });
    load([t], true);
    actions.toggleDone(t);
    expect(successTexts()).toEqual([]);
    expect(getData().tasks).toHaveLength(1);
    expect(getData().tasks[0].status).toBe("todo");
  });

  it("archive, duplicate, reschedule and quick capture claim nothing and offer no Undo", () => {
    const late = task("Late", { dueAt: new Date(NOW.getTime() - 3 * 86400000).toISOString() });
    load([late], true);
    actions.archiveTasks([late.id]);
    expect(actions.duplicateTask(late)).toBeNull();
    expect(actions.rescheduleOverdue("2026-12-05")).toBe(0);
    expect(actions.createFromParsed({ title: "Captured", dueAt: null, timed: false, priority: null, estimateMinutes: null, recurrence: null, reminderMinutes: null, projectName: null, labelNames: [] } as never)).toBeNull();
    expect(actions.createTask({ title: "New" })).toBeNull();
    expect(actions.updateTask(late.id, { title: "Changed" })).toBe(false);
    expect(toasts.success).not.toHaveBeenCalled();
    expect(offeredUndo()).toBe(false);
    expect(titles()).toEqual(["Late"]);
    expect(getData().tasks[0].archivedAt).toBeNull();
  });

  it("explains the restriction once, not with a toast per click", () => {
    const t = task("Keep me");
    load([t], true);
    actions.deleteTasks([t.id]);
    actions.toggleDone(t);
    actions.archiveTasks([t.id]);
    expect(toasts.info).toHaveBeenCalledTimes(1);
    expect(toasts.info.mock.calls[0][0]).toContain("shared demo account");
  });
});

describe("in an ordinary account", () => {
  it("a successful delete still says so, offers Undo, and Undo brings the task back", () => {
    const t = task("Delete me");
    load([t], false);
    actions.deleteTasks([t.id]);
    expect(successTexts()).toEqual(["Task deleted"]);
    expect(offeredUndo()).toBe(true);
    expect(titles()).toEqual([]);
    const undo = (toasts.success.mock.calls[0][1] as { action: { onClick: () => void } }).action;
    undo.onClick();
    expect(titles()).toEqual(["Delete me"]);
  });

  it("completing still confirms, recurring tasks still schedule the next occurrence", () => {
    const once = task("Once");
    const daily = task("Daily", { dueAt: NOW.toISOString(), recurrence: { freq: "daily", interval: 1 } as Task["recurrence"] });
    load([once, daily], false);
    actions.toggleDone(once);
    actions.toggleDone(daily);
    expect(successTexts()).toEqual(["Task completed", "Completed. Next occurrence scheduled."]);
    expect(getData().tasks.filter((t) => t.title === "Daily")).toHaveLength(2);
  });

  it("archive and duplicate still confirm", () => {
    const t = task("Original");
    load([t], false);
    expect(actions.duplicateTask(t)).toEqual(expect.any(String));
    actions.archiveTasks([t.id]);
    expect(successTexts()).toEqual(["Task duplicated", "Task archived"]);
  });

  it("a change that fails validation is reported as an error, never as a success", () => {
    const t = task("x".repeat(499));
    load([t], false);
    // "(copy)" makes the title longer than the 500 characters allowed.
    expect(actions.duplicateTask(t)).toBeNull();
    expect(toasts.success).not.toHaveBeenCalled();
    expect(toasts.error).toHaveBeenCalled();
    expect(getData().tasks).toHaveLength(1);
  });
});

describe("the focus timer", () => {
  /** A 5-minute timer run to the end on the test clock, as the page's once-a-second check would. */
  function runFiveMinutes() {
    const focus = useFocus.getState();
    focus.setCustom(5);
    focus.start();
    vi.setSystemTime(new Date(Date.now() + 5 * 60_000 + 1000));
    useFocus.getState().check();
  }
  const queuedFocus = () => useStore.getState().pending.filter((c) => c.type === "focus.create");

  it("in a demo account runs as a preview: nothing is queued, and it says the session wasn't saved", () => {
    load([task("Study")], true);
    runFiveMinutes();
    expect(queuedFocus()).toEqual([]);
    expect(useStore.getState().pending).toEqual([]);
    expect(getData().focusSessions).toEqual([]);
    expect(toasts.success).not.toHaveBeenCalled();
    expect(toasts.info).toHaveBeenCalledWith("Focus session complete", { description: expect.stringContaining("doesn't save focus sessions") });
    // Stopping a session part-way queues nothing either.
    const focus = useFocus.getState();
    focus.setMode("work");
    focus.start();
    vi.setSystemTime(new Date(Date.now() + 2 * 60_000));
    useFocus.getState().reset();
    expect(useStore.getState().pending).toEqual([]);
  });

  it("in an ordinary account still records the session and confirms it", () => {
    load([task("Study")], false);
    runFiveMinutes();
    expect(queuedFocus()).toHaveLength(1);
    expect(getData().focusSessions).toHaveLength(1);
    expect(getData().focusSessions[0]).toMatchObject({ completed: true, plannedSeconds: 300 });
    expect(toasts.success).toHaveBeenCalledWith("Focus session complete", { description: "Nice work. Time for a break." });
  });
});
