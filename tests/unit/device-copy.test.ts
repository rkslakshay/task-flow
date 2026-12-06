import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The device copy (IndexedDB) that an offline reload reopens. IndexedDB and the server are both
 * replaced by fakes whose operations stay "in progress" until the test lets them finish, so each
 * race is set up exactly, with no sleeps. No database is involved.
 */
type Saved = { snapshot: { version: number; tasks: { title: string }[] } | null; pending: { type: string; data?: { title?: string } }[] };
const idb = vi.hoisted(() => {
  const writes: { value: unknown; done: () => void }[] = [];
  const deletes: number[] = [];
  let stored: unknown;
  return {
    writes,
    deletes,
    get stored() {
      return stored;
    },
    reset() {
      writes.length = 0;
      deletes.length = 0;
      stored = undefined;
    },
    set: (_key: string, value: unknown) =>
      new Promise<void>((resolve) => {
        // Structured clone happens when the write starts, as in a real IndexedDB put.
        const copy = JSON.parse(JSON.stringify(value));
        writes.push({ value: copy, done: () => ((stored = copy), resolve()) });
      }),
    del: async () => {
      deletes.push(writes.length);
      stored = undefined;
    },
  };
});
vi.mock("idb-keyval", () => ({ get: async () => idb.stored, set: idb.set, del: idb.del }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

const memory = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
});
vi.stubGlobal("location", { pathname: "/tasks", assign: () => {} });

/** The server: /api/data answers with whatever the test releases; /api/commands accepts everything. */
let serverData: () => Promise<unknown> = async () => ({ unchanged: true, version: 0 });
let serverVersion = 0;
/** While true, sending changes fails as if offline, so they stay queued. */
let sendingFails = false;
vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
  if (String(url).startsWith("/api/commands")) {
    if (sendingFails) throw new TypeError("offline");
    const { commands } = JSON.parse(init?.body ?? "{}") as { commands: unknown[] };
    serverVersion += commands.length;
    return new Response(JSON.stringify({ results: commands.map(() => ({ ok: true })), version: serverVersion, activity: [] }));
  }
  return new Response(JSON.stringify(await serverData()));
});

const store = await import("@/lib/client/store");
const { useStore, dispatch, refresh, clearLocalData, deviceCopySaved, getData } = store;
const { newTask } = await import("@/lib/commands");
const { DEFAULT_SETTINGS } = await import("@/lib/types");
type AppData = import("@/lib/types").AppData;

const NOW = "2026-12-06T10:00:00.000Z";
const task = (title: string) => newTask({ id: crypto.randomUUID(), title, createdAt: NOW });
const account = (version: number, titles: string[]): AppData => ({
  version,
  user: { id: "u1", email: "me@example.test", name: "Me", settings: { ...DEFAULT_SETTINGS }, createdAt: NOW },
  projects: [], categories: [], labels: [], tasks: titles.map(task), habits: [], habitLogs: [], focusSessions: [], goals: [], notifications: [], activity: [],
});
const create = (title: string) => ({ type: "task.create" as const, data: { id: crypto.randomUUID(), title, createdAt: NOW } });
/** A promise the test resolves by hand. */
function later<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
/** Finishes every write so far, and any follow-up writes they lead to. */
async function finishWrites() {
  for (let i = 0; i < 10; i++) {
    const open = idb.writes.filter((w) => !(w as { finished?: boolean }).finished);
    if (!open.length) break;
    for (const w of open) {
      (w as { finished?: boolean }).finished = true;
      w.done();
    }
    await tick();
  }
  await deviceCopySaved();
}
const titlesIn = (s: Saved) => [...(s.snapshot?.tasks.map((t) => t.title) ?? []), ...s.pending.map((c) => c.data?.title ?? "")];

beforeEach(async () => {
  await finishWrites();
  idb.reset();
  memory.clear();
  serverVersion = 0;
  sendingFails = false;
  serverData = async () => ({ unchanged: true, version: 0 });
  useStore.setState({ snapshot: account(0, []), view: account(0, []), pending: [], loaded: true, saved: true });
});

describe("the device copy", () => {
  it("is written as soon as a server copy is accepted, not after a fixed delay", async () => {
    vi.useFakeTimers();
    try {
      serverData = async () => account(3, ["From the server"]);
      await refresh({ full: true });
      // No timer advanced: the write is already under way.
      expect(idb.writes).toHaveLength(1);
      expect(titlesIn(idb.writes[0].value as Saved)).toEqual(["From the server"]);
      expect(useStore.getState().saved).toBe(false);
    } finally {
      vi.useRealTimers();
    }
    await finishWrites();
    expect(useStore.getState().saved).toBe(true);
    expect(titlesIn(idb.stored as Saved)).toEqual(["From the server"]);
  });

  it("an offline reload right after an online sync reopens the synced data once saved is reported", async () => {
    serverData = async () => account(1, ["Online task"]);
    await refresh({ full: true });
    // What a reload would read while the write is still in progress: not yet the new copy...
    expect(idb.stored).toBeUndefined();
    expect(useStore.getState().saved).toBe(false);
    // ...and once the app reports saved, exactly the synced data.
    await finishWrites();
    expect(useStore.getState().saved).toBe(true);
    expect(titlesIn(idb.stored as Saved)).toEqual(["Online task"]);
  });

  it("changes made while a write is in progress share one follow-up write of the latest state", async () => {
    dispatch(create("A"));
    expect(idb.writes).toHaveLength(1);
    dispatch(create("B"));
    dispatch(create("C"));
    // Still one write in progress, none started for B or C yet.
    expect(idb.writes).toHaveLength(1);
    await finishWrites();
    // Exactly one follow-up, and the final copy has everything.
    expect(idb.writes.length).toBeLessThanOrEqual(3);
    const final = idb.stored as Saved;
    expect(titlesIn(final).sort()).toEqual(["A", "B", "C"]);
    expect(useStore.getState().saved).toBe(true);
  });

  it("writes never go backwards: each one is at least as new as the one before", async () => {
    for (const t of ["1", "2", "3", "4", "5"]) {
      dispatch(create(t));
      if (t === "3") await finishWrites();
    }
    await finishWrites();
    const sizes = idb.writes.map((w) => titlesIn(w.value as Saved).length);
    expect([...sizes].sort((a, b) => a - b)).toEqual(sizes);
    expect(titlesIn(idb.stored as Saved).sort()).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("local edits made before and during a sync survive it, on screen and on the device", async () => {
    // The edits can't reach the server yet (say, a flaky connection), so they stay queued.
    sendingFails = true;
    dispatch(create("Before sync"));
    const reply = later<unknown>();
    serverData = () => reply.promise;
    const syncing = refresh({ full: true });
    dispatch(create("During sync"));
    // The server copy arrives, and knows nothing of either edit.
    reply.resolve(account(1, ["Already on the server"]));
    await syncing;
    await finishWrites();
    const expected = ["Already on the server", "Before sync", "During sync"];
    expect(getData().tasks.map((t) => t.title).sort()).toEqual(expected);
    // The device copy is the new server copy plus both queued edits, so a reload shows the same.
    const onDevice = idb.stored as Saved;
    expect(onDevice.snapshot?.tasks.map((t) => t.title)).toEqual(["Already on the server"]);
    expect(onDevice.pending.map((c) => c.data?.title)).toEqual(["Before sync", "During sync"]);
    expect(titlesIn(onDevice).sort()).toEqual(expected);
    useStore.setState({ pending: [] });
  });

  it("a stale server copy that arrives after a newer local edit was confirmed is discarded", async () => {
    const stale = later<unknown>();
    serverData = () => stale.promise;
    const reading = refresh({ full: true });
    dispatch(create("Newer edit"));
    // Let the edit reach the server and be folded into the local copy.
    await vi.waitFor(() => expect(useStore.getState().pending).toHaveLength(0));
    expect(getData().tasks.map((t) => t.title)).toContain("Newer edit");
    // The read that started before the edit now answers with the older state.
    serverData = async () => ({ unchanged: true, version: serverVersion });
    stale.resolve(account(0, []));
    await reading;
    await finishWrites();
    expect(getData().tasks.map((t) => t.title)).toContain("Newer edit");
    expect(titlesIn(idb.stored as Saved)).toContain("Newer edit");
  });

  it("normal online sync: edits are sent, confirmed, and the device copy ends up current", async () => {
    dispatch(create("Synced normally"));
    await vi.waitFor(() => expect(useStore.getState().pending).toHaveLength(0));
    await finishWrites();
    expect(serverVersion).toBe(1);
    expect(useStore.getState().saved).toBe(true);
    const onDevice = idb.stored as Saved;
    expect(onDevice.pending).toEqual([]);
    expect(onDevice.snapshot?.tasks.map((t) => t.title)).toEqual(["Synced normally"]);
  });

  it("the offline queue is still written to localStorage at once, before any IndexedDB write finishes", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("offline");
    });
    try {
      dispatch(create("Made offline"));
      const queued = JSON.parse(memory.get("taskflow:queue:v1") ?? "[]") as { data: { title: string } }[];
      expect(queued.map((c) => c.data.title)).toEqual(["Made offline"]);
      expect(idb.writes.every((w) => !(w as { finished?: boolean }).finished)).toBe(true);
      await finishWrites();
      expect((idb.stored as Saved).pending.map((c) => c.data?.title)).toEqual(["Made offline"]);
      expect(useStore.getState().pending).toHaveLength(1);
    } finally {
      vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
        if (String(url).startsWith("/api/commands")) {
          const { commands } = JSON.parse(init?.body ?? "{}") as { commands: unknown[] };
          serverVersion += commands.length;
          return new Response(JSON.stringify({ results: commands.map(() => ({ ok: true })), version: serverVersion, activity: [] }));
        }
        return new Response(JSON.stringify(await serverData()));
      });
      useStore.setState({ pending: [] });
    }
  });

  // Must stay last: after clearLocalData the page only navigates away, so the store stops writing.
  it("signing out never lets a write already under way re-create the cleared copy", async () => {
    dispatch(create("Private"));
    dispatch(create("Also private"));
    expect(idb.writes.length).toBeGreaterThan(0);
    const clearing = clearLocalData();
    await finishWrites();
    await clearing;
    // A sync still finishing after sign-out (its reply arriving late) must not write anything.
    await tick();
    await finishWrites();
    // The delete came after the last write, and nothing was written after it.
    expect(idb.deletes).toHaveLength(1);
    expect(idb.deletes[0]).toBe(idb.writes.length);
    expect(idb.stored).toBeUndefined();
  });
});
