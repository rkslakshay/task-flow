"use client";

import { del, get, set } from "idb-keyval";
import { toast } from "sonner";
import { create } from "zustand";
import { applyCommand, commandSchema, type Command } from "@/lib/commands";
import { setZone } from "@/lib/dates";
import type { AppData } from "@/lib/types";

/**
 * The local-first sync engine.
 *   view = serverSnapshot + every command not yet confirmed by the server.
 * The UI reads `view` and so never waits for the network. Snapshot and queue are
 * persisted to IndexedDB, so the app opens and accepts edits with no connection;
 * the queue is replayed in order when the server is reachable again.
 */

const CACHE_KEY = "taskflow:state:v1";
const QUEUE_KEY = "taskflow:queue:v1";
const BATCH_SIZE = 50;
const RETRY_MS = 15000;
const POLL_MS = 60000;

function mergeActivity(fresh: AppData["activity"], old: AppData["activity"]) {
  const ids = new Set(fresh.map((a) => a.id));
  return [...fresh, ...old.filter((a) => !ids.has(a.id))].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100);
}

export type SyncStatus = "synced" | "syncing" | "offline";

type State = {
  snapshot: AppData | null;
  pending: Command[];
  view: AppData | null;
  loaded: boolean;
  loadError: string | null;
  sync: SyncStatus;
  lastSyncedAt: number | null;
};

export const useStore = create<State>(() => ({
  snapshot: null,
  pending: [],
  view: null,
  loaded: false,
  loadError: null,
  sync: "syncing",
  lastSyncedAt: null,
}));

const compute = (snapshot: AppData | null, pending: Command[]) => (snapshot ? pending.reduce(applyCommand, snapshot) : null);

function publish(partial: Partial<State>) {
  const s = useStore.getState();
  const snapshot = partial.snapshot === undefined ? s.snapshot : partial.snapshot;
  const pending = partial.pending ?? s.pending;
  const view = compute(snapshot, pending);
  if (view) setZone(view.user.settings.timezone);
  useStore.setState({ ...partial, view });
}

/**
 * IndexedDB holds the snapshot, but its writes are asynchronous and die with the page.
 * The queue is also written synchronously to localStorage, so an edit is durable the
 * instant it is made, even if the page closes or reloads in the next millisecond.
 */
let snapshotTimer: ReturnType<typeof setTimeout> | null = null;

function persist() {
  const { pending } = useStore.getState();
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(pending));
  } catch {
    localStorage.removeItem(QUEUE_KEY); // over quota: IndexedDB's copy below becomes the source
  }
  // Cloning the whole snapshot is the expensive part, so bursts of changes share one write.
  if (snapshotTimer) clearTimeout(snapshotTimer);
  snapshotTimer = setTimeout(() => {
    const s = useStore.getState();
    void set(CACHE_KEY, { snapshot: s.snapshot, pending: s.pending }).catch(() => {});
  }, 250);
}

function readQueue(fallback: Command[]): Command[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (raw) return JSON.parse(raw) as Command[];
  } catch {
    /* corrupted or blocked: use the IndexedDB copy */
  }
  return fallback;
}

let channel: BroadcastChannel | null = null;
let flushing = false;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

function goToLogin() {
  if (!location.pathname.startsWith("/login")) location.assign("/login");
}

/** Bumped whenever the server state changes, so an older in-flight read can be discarded. */
let generation = 0;

/**
 * Reads the server's state. Normally it first asks whether anything changed since this
 * copy's version, which costs a few bytes; only a changed account downloads everything.
 * `full` always downloads, and is used on start so any drift corrects itself.
 */
export async function refresh(opts: { full?: boolean } = {}): Promise<void> {
  const startedAt = generation;
  const known = useStore.getState().snapshot?.version;
  const quick = !opts.full && typeof known === "number" && !useStore.getState().pending.length;
  try {
    const res = await fetch(quick ? `/api/data?since=${known}` : "/api/data", { cache: "no-store" });
    if (res.status === 401) {
      // Keep local data and queued edits: signing back in as the same user replays them.
      goToLogin();
      return;
    }
    if (!res.ok) throw new Error(`Server returned ${res.status}`);
    const body = (await res.json()) as AppData | { unchanged: true; version: number };
    if (startedAt !== generation) {
      scheduleRefresh();
      return;
    }
    if ("unchanged" in body) {
      useStore.setState({ loaded: true, loadError: null, sync: useStore.getState().pending.length ? "syncing" : "synced", lastSyncedAt: Date.now() });
      return;
    }
    const snapshot = body;
    publish({
      snapshot,
      loaded: true,
      loadError: null,
      sync: useStore.getState().pending.length ? "syncing" : "synced",
      lastSyncedAt: Date.now(),
    });
    persist();
  } catch (err) {
    const s = useStore.getState();
    useStore.setState({
      sync: "offline",
      loaded: true,
      loadError: s.snapshot ? null : err instanceof Error ? err.message : "Could not load your data",
    });
    scheduleRetry();
  }
}

function scheduleRefresh(delay = 250) {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => void refresh(), delay);
}

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (useStore.getState().pending.length) void flush();
    else void refresh();
  }, RETRY_MS);
}

export async function flush(): Promise<void> {
  if (flushing) return;
  flushing = true;
  let sent = false;
  let needsRead = false;
  let batchSize = BATCH_SIZE;
  try {
    while (useStore.getState().pending.length) {
      useStore.setState({ sync: "syncing" });
      const batch = useStore.getState().pending.slice(0, batchSize);
      let res: Response;
      try {
        res = await fetch("/api/commands", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ commands: batch }),
        });
      } catch {
        useStore.setState({ sync: "offline" });
        scheduleRetry();
        return;
      }
      if (res.status === 401) {
        // Keep the queue: signing back in on this device replays it.
        useStore.setState({ sync: "offline" });
        goToLogin();
        return;
      }
      if (res.status >= 500) {
        useStore.setState({ sync: "offline" });
        scheduleRetry();
        return;
      }
      if (!res.ok) {
        // The server rejects a whole batch if any command in it is invalid. Never discard
        // the good ones with the bad: retry one at a time and drop only the culprit.
        if (batch.length > 1) {
          batchSize = 1;
          continue;
        }
        toast.error("A change could not be saved");
        publish({ pending: useStore.getState().pending.slice(1) });
        persist();
        needsRead = true;
      } else {
        const reply = (await res.json()) as { results: { ok: boolean; error?: string }[]; version?: number; activity?: AppData["activity"] };
        const { results } = reply;
        const failed = results.filter((r) => !r.ok);
        if (failed.length) toast.error(failed[0].error ?? "A change could not be saved");
        // Fold confirmed commands into the snapshot so the view stays stable until the next read.
        const s = useStore.getState();
        const confirmed = batch.filter((_, i) => results[i]?.ok);
        let snapshot = s.snapshot ? confirmed.reduce(applyCommand, s.snapshot) : null;
        // Exactly our own changes landed, and nothing else: the folded copy is the server's state.
        // Anything else (a rejection, another device's edit, an unknown version) means re-read.
        const exact = !!s.snapshot && typeof s.snapshot.version === "number" && reply.version === s.snapshot.version + confirmed.length && !failed.length;
        if (snapshot && exact) snapshot = { ...snapshot, version: reply.version!, activity: mergeActivity(reply.activity ?? [], snapshot.activity) };
        else needsRead = true;
        publish({ snapshot, pending: s.pending.slice(batch.length) });
        persist();
      }
      generation++;
      sent = true;
    }
    if (sent) {
      channel?.postMessage("changed");
      if (needsRead) scheduleRefresh();
      else useStore.setState({ sync: "synced", lastSyncedAt: Date.now() });
    } else {
      useStore.setState({ sync: "synced" });
    }
  } finally {
    flushing = false;
  }
}

/** Apply one or more changes now; they reach the server as soon as it can be reached. */
export function dispatch(...commands: Command[]) {
  if (!commands.length) return;
  // Same rules as the server, checked up front, so nothing is shown as saved that could not be.
  const valid: Command[] = [];
  for (const c of commands) {
    const parsed = commandSchema.safeParse(c);
    if (parsed.success) valid.push(parsed.data);
    else toast.error(parsed.error.issues[0]?.code === "too_big" ? "That is too long to save" : "That change could not be saved");
  }
  if (!valid.length) return;
  publish({ pending: [...useStore.getState().pending, ...valid] });
  persist();
  void flush();
}

let started = false;

export async function startSync() {
  if (started) return;
  started = true;
  try {
    const cached = await get<{ snapshot: AppData | null; pending: Command[] }>(CACHE_KEY);
    if (cached?.snapshot) publish({ snapshot: cached.snapshot, pending: readQueue(cached.pending ?? []), loaded: true });
  } catch {
    /* IndexedDB blocked: the app still works online */
  }
  if (typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel("taskflow-sync");
    channel.onmessage = () => scheduleRefresh(100);
  }
  window.addEventListener("online", () => void flush().then(() => refresh()));
  window.addEventListener("offline", () => useStore.setState({ sync: "offline" }));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && !useStore.getState().pending.length) scheduleRefresh(50);
  });
  window.addEventListener("focus", () => {
    if (!useStore.getState().pending.length) scheduleRefresh(50);
  });
  // Picks up edits from other devices. A no-change check is a few bytes, so this is cheap.
  setInterval(() => {
    if (document.visibilityState === "visible" && !useStore.getState().pending.length && navigator.onLine) void refresh();
  }, POLL_MS);
  if (useStore.getState().pending.length) await flush();
  await refresh({ full: true });
}

/** After sign-in: keep this device's cache and queue only if they belong to the same account. */
export async function prepareLocalDataFor(email: string) {
  const cached = await get<{ snapshot: AppData | null }>(CACHE_KEY).catch(() => null);
  if (cached?.snapshot && cached.snapshot.user.email !== email.trim().toLowerCase()) await clearLocalData();
}

/** Removes everything cached on this device. Called on sign-out and new registrations. */
export async function clearLocalData() {
  // The view stays in memory until the imminent page change, so mounted screens never read null.
  useStore.setState({ pending: [] });
  if (snapshotTimer) clearTimeout(snapshotTimer);
  await del(CACHE_KEY).catch(() => {});
  try {
    localStorage.removeItem(QUEUE_KEY);
    localStorage.removeItem("taskflow:focus");
    localStorage.removeItem("taskflow:planner");
    const reg = await navigator.serviceWorker?.getRegistration();
    reg?.active?.postMessage({ type: "CLEAR_PAGES" });
  } catch {
    /* nothing cached */
  }
}

export const useData = <T,>(selector: (d: AppData) => T): T => useStore((s) => selector(s.view as AppData));
export const getData = () => useStore.getState().view as AppData;
