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
  /** The device copy in IndexedDB matches what is shown: a reload, even offline, reopens exactly this. */
  saved: boolean;
};

export const useStore = create<State>(() => ({
  snapshot: null,
  pending: [],
  view: null,
  loaded: false,
  loadError: null,
  sync: "syncing",
  lastSyncedAt: null,
  saved: true,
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
function persist() {
  if (cleared) return;
  const { pending } = useStore.getState();
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(pending));
  } catch {
    localStorage.removeItem(QUEUE_KEY); // over quota: IndexedDB's copy below becomes the source
  }
  saveDeviceCopy();
}

/*
 * The device copy (server snapshot + queue) in IndexedDB.
 *
 * A write starts as soon as anything changes; there is no fixed delay, because a page reloaded
 * (or taken offline and reloaded) in that window used to reopen an older copy. Cloning the whole
 * snapshot is the expensive part, so while one write is in progress, any further changes share a
 * single follow-up write of the latest state. Writes run strictly one after another, so an older
 * state can never land after a newer one.
 */
let saving: Promise<void> | null = null;
let saveAgain = false;
/**
 * Set by clearLocalData (sign-out, account switch or deletion), after which this page only
 * navigates away. From then on nothing is written to the device, so a sync still finishing in
 * the background can never put the account's data back after it was cleared.
 */
let cleared = false;

function saveDeviceCopy() {
  if (cleared) return;
  saveAgain = true;
  if (saving) return;
  useStore.setState({ saved: false });
  saving = (async () => {
    while (saveAgain && !cleared) {
      saveAgain = false;
      const s = useStore.getState();
      try {
        await set(CACHE_KEY, { snapshot: s.snapshot, pending: s.pending });
      } catch {
        /* IndexedDB blocked or full: the queue is still safe in localStorage */
      }
    }
    saving = null;
    if (!cleared) useStore.setState({ saved: true });
  })();
}

/** Resolves once every change so far is in the device copy. */
export async function deviceCopySaved(): Promise<void> {
  while (saving) await saving;
}

/**
 * Best effort when the page is being hidden or closed: if a follow-up write is still waiting
 * behind one in progress, start it now. A browser may still end the page before an
 * asynchronous IndexedDB write completes, so this narrows the window; it cannot close it.
 */
function saveBeforeLeaving() {
  if (cleared || !saveAgain || !saving) return;
  // The queued follow-up still runs afterwards (IndexedDB commits writes in the order they
  // start), so \`saved\` only turns true once everything is in. At most one extra write, and only
  // when the page is hidden mid-save.
  const s = useStore.getState();
  void set(CACHE_KEY, { snapshot: s.snapshot, pending: s.pending }).catch(() => {});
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
      if (res.status === 403 && (await res.clone().json().catch(() => null))?.code === "read_only") {
        // A shared demo account: none of the queued changes can ever be saved. Say so, drop
        // them all, and show the account as the server has it.
        const dropped = useStore.getState().pending.length;
        toast.info(dropped > 1 ? `${READ_ONLY_NOTICE} ${dropped} unsaved changes were discarded.` : READ_ONLY_NOTICE, { id: "read-only" });
        publish({ pending: [] });
        persist();
        needsRead = true;
        sent = true;
        break;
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
        const reply = (await res.json()) as { results: { ok: boolean; error?: string; retry?: boolean }[]; version?: number; activity?: AppData["activity"] };
        const { results } = reply;
        // The server stops at the first change it could not write because the database was busy.
        // That change and everything after it stay queued, in order, and are sent again shortly.
        const retryFrom = results.findIndex((r) => r.retry);
        const handled = retryFrom === -1 ? batch.length : retryFrom;
        const failed = results.slice(0, handled).filter((r) => !r.ok);
        if (failed.length) toast.error(failed[0].error ?? "A change could not be saved");
        // Fold confirmed commands into the snapshot so the view stays stable until the next read.
        const s = useStore.getState();
        const confirmed = batch.slice(0, handled).filter((_, i) => results[i]?.ok);
        let snapshot = s.snapshot ? confirmed.reduce(applyCommand, s.snapshot) : null;
        // Exactly our own changes landed, and nothing else: the folded copy is the server's state.
        // Anything else (a rejection, another device's edit, an unknown version) means re-read.
        const exact = retryFrom === -1 && !!s.snapshot && typeof s.snapshot.version === "number" && reply.version === s.snapshot.version + confirmed.length && !failed.length;
        if (snapshot && exact) snapshot = { ...snapshot, version: reply.version!, activity: mergeActivity(reply.activity ?? [], snapshot.activity) };
        else needsRead = true;
        publish({ snapshot, pending: s.pending.slice(handled) });
        persist();
        if (retryFrom !== -1) {
          useStore.setState({ sync: "offline" });
          scheduleRetry();
          return;
        }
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

/** A shared demo account: the server refuses every change, so none is shown or queued. */
export const isReadOnly = () => !!useStore.getState().view?.user.readOnly;
export const useReadOnly = () => useStore((s) => !!s.view?.user.readOnly);

export const READ_ONLY_NOTICE = "This is a shared demo account, so changes aren't saved. Create your own account to make changes.";
let lastReadOnlyNotice = 0;
/** Says why nothing happened, without stacking a toast for every click. */
export function noteReadOnly() {
  if (Date.now() - lastReadOnlyNotice < 4000) return;
  lastReadOnlyNotice = Date.now();
  toast.info(READ_ONLY_NOTICE, { id: "read-only" });
}

/** Changes the app makes by itself (reminders), as opposed to something the person did. */
const isAutomatic = (c: Command) => c.type === "notification.create";

/**
 * Apply one or more changes now; they reach the server as soon as it can be reached.
 *
 * Returns true only when every change was applied on this device and queued for the server, so
 * callers may then say it worked (a success toast, an Undo). False means nothing was saved: a
 * read-only demo account (already explained to the person), or a change that failed validation
 * (already reported). A queued change the server later refuses is reported by the sync engine.
 */
export function dispatch(...commands: Command[]): boolean {
  if (!commands.length) return false;
  if (isReadOnly()) {
    // Never applied locally or queued, so nothing looks saved that is not.
    if (!commands.every(isAutomatic)) noteReadOnly();
    return false;
  }
  // Same rules as the server, checked up front, so nothing is shown as saved that could not be.
  const valid: Command[] = [];
  for (const c of commands) {
    const parsed = commandSchema.safeParse(c);
    if (parsed.success) valid.push(parsed.data);
    else toast.error(parsed.error.issues[0]?.code === "too_big" ? "That is too long to save" : "That change could not be saved");
  }
  if (!valid.length) return false;
  publish({ pending: [...useStore.getState().pending, ...valid] });
  persist();
  void flush();
  return valid.length === commands.length;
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
    if (document.visibilityState === "hidden") saveBeforeLeaving();
    if (document.visibilityState === "visible" && !useStore.getState().pending.length) scheduleRefresh(50);
  });
  window.addEventListener("pagehide", saveBeforeLeaving);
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
  // Stop further writes, and let one already under way finish before deleting, so nothing of
  // this account is written back afterwards.
  cleared = true;
  saveAgain = false;
  await deviceCopySaved();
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
