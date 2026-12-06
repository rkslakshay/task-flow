"use client";

import { create } from "zustand";
import { toast } from "sonner";
import { dispatch, getData, isReadOnly } from "./store";
import { newId, nowIso, updateTask } from "./actions";
import { deliver, playChime } from "./notify";

/**
 * The timer stores an absolute end time rather than counting ticks, so it stays
 * correct through throttled background tabs, navigation, reloads and sleep.
 */

export type FocusMode = "work" | "short" | "long";
const KEY = "taskflow:focus";

type Persisted = {
  mode: FocusMode;
  running: boolean;
  endsAt: number | null;
  remaining: number;
  planned: number;
  taskId: string | null;
  cycle: number;
  startedAt: string | null;
  custom: boolean;
};

type FocusState = Persisted & {
  tick: number;
  init: () => void;
  start: () => void;
  pause: () => void;
  reset: () => void;
  skip: () => void;
  setMode: (m: FocusMode) => void;
  setCustom: (minutes: number) => void;
  setTask: (id: string | null) => void;
  check: () => void;
};

const durationFor = (mode: FocusMode) => {
  const s = getData()?.user.settings;
  const min = mode === "work" ? (s?.pomodoroWork ?? 25) : mode === "short" ? (s?.pomodoroShort ?? 5) : (s?.pomodoroLong ?? 15);
  return min * 60;
};

export const secondsLeft = (s: Pick<Persisted, "running" | "endsAt" | "remaining">) =>
  s.running && s.endsAt ? Math.max(0, Math.ceil((s.endsAt - Date.now()) / 1000)) : s.remaining;

function save(s: Persisted) {
  try {
    const { mode, running, endsAt, remaining, planned, taskId, cycle, startedAt, custom } = s;
    localStorage.setItem(KEY, JSON.stringify({ mode, running, endsAt, remaining, planned, taskId, cycle, startedAt, custom }));
  } catch {}
}

function recordSession(s: Persisted, endedAtMs: number, actualSeconds: number, completed: boolean) {
  if (s.mode !== "work" || actualSeconds < 60) return;
  // A read-only demo account: the timer runs as a preview, and nothing is queued to save.
  if (isReadOnly()) return;
  const startedAt = s.startedAt ?? new Date(endedAtMs - actualSeconds * 1000).toISOString();
  dispatch({
    type: "focus.create",
    data: {
      // Derived from the end time, so two tabs finishing at once still store one session.
      id: completed && s.endsAt ? `f-${getData().user.id.slice(0, 8)}-${s.endsAt}` : newId(),
      taskId: s.taskId,
      kind: s.custom ? "custom" : "pomodoro",
      plannedSeconds: s.planned,
      actualSeconds,
      completed,
      startedAt,
      endedAt: new Date(endedAtMs).toISOString(),
    },
  });
  const task = s.taskId ? getData().tasks.find((t) => t.id === s.taskId) : null;
  if (task) updateTask(task.id, { actualMinutes: (task.actualMinutes ?? 0) + Math.round(actualSeconds / 60) });
}

export const useFocus = create<FocusState>((set, get) => {
  const update = (partial: Partial<Persisted>) => {
    set(partial);
    save(get());
  };
  return {
    mode: "work",
    running: false,
    endsAt: null,
    remaining: 25 * 60,
    planned: 25 * 60,
    taskId: null,
    cycle: 0,
    startedAt: null,
    custom: false,
    tick: 0,
    init() {
      let restored: Persisted | null = null;
      try {
        const raw = localStorage.getItem(KEY);
        if (raw) restored = JSON.parse(raw);
      } catch {}
      if (restored) {
        set(restored);
        get().check();
      } else {
        const planned = durationFor("work");
        set({ planned, remaining: planned });
      }
      // Keep every open tab showing the same timer.
      window.addEventListener("storage", (e) => {
        if (e.key === KEY && e.newValue) {
          try {
            set(JSON.parse(e.newValue) as Persisted);
          } catch {}
        }
      });
    },
    start() {
      const s = get();
      if (s.running) return;
      update({ running: true, endsAt: Date.now() + s.remaining * 1000, startedAt: s.startedAt ?? nowIso() });
    },
    pause() {
      const s = get();
      if (!s.running) return;
      update({ running: false, remaining: secondsLeft(s), endsAt: null });
    },
    reset() {
      const s = get();
      const elapsed = s.planned - secondsLeft(s);
      recordSession(s, Date.now(), elapsed, false);
      const planned = s.custom ? s.planned : durationFor(s.mode);
      update({ running: false, endsAt: null, remaining: planned, planned, startedAt: null });
    },
    skip() {
      const s = get();
      const elapsed = s.planned - secondsLeft(s);
      recordSession(s, Date.now(), elapsed, false);
      const settings = getData()?.user.settings;
      const next: FocusMode = s.mode === "work" ? ((s.cycle + 1) % (settings?.pomodoroLongEvery ?? 4) === 0 ? "long" : "short") : "work";
      const planned = durationFor(next);
      update({ mode: next, custom: false, running: false, endsAt: null, remaining: planned, planned, startedAt: null });
    },
    setMode(mode) {
      const planned = durationFor(mode);
      update({ mode, custom: false, running: false, endsAt: null, remaining: planned, planned, startedAt: null });
    },
    setCustom(minutes) {
      const planned = Math.max(1, Math.min(180, Math.round(minutes))) * 60;
      update({ mode: "work", custom: true, running: false, endsAt: null, remaining: planned, planned, startedAt: null });
    },
    setTask(taskId) {
      update({ taskId });
    },
    check() {
      const s = get();
      set({ tick: s.tick + 1 });
      // An untouched timer follows the Settings page; one already in use keeps its length.
      if (!s.running && !s.custom && s.remaining === s.planned) {
        const planned = durationFor(s.mode);
        if (planned !== s.planned) update({ planned, remaining: planned });
      }
      if (!s.running || !s.endsAt || Date.now() < s.endsAt) return;
      // Another tab may have just finished this session: its write is visible synchronously.
      try {
        const stored = JSON.parse(localStorage.getItem(KEY) ?? "null") as Persisted | null;
        if (stored && stored.endsAt !== s.endsAt) {
          set(stored);
          return;
        }
      } catch {}
      const endedAt = s.endsAt;
      recordSession(s, endedAt, s.planned, true);
      const d = getData();
      const settings = d?.user.settings;
      const cycle = s.mode === "work" ? s.cycle + 1 : s.cycle;
      const next: FocusMode = s.mode === "work" ? (cycle % (settings?.pomodoroLongEvery ?? 4) === 0 ? "long" : "short") : "work";
      const wasWork = s.mode === "work";
      const planned = durationFor(next);
      update({ mode: next, custom: false, cycle, running: false, endsAt: null, remaining: planned, planned, startedAt: null });
      playChime();
      const title = wasWork ? "Focus session complete" : "Break is over";
      const body = wasWork ? "Nice work. Time for a break." : "Ready for the next session?";
      if (wasWork && isReadOnly()) toast.info(title, { description: "This shared demo account doesn't save focus sessions." });
      else toast.success(title, { description: body });
      if (settings?.notifyFocus) {
        deliver({ type: "focus", title, body, href: "/focus", dedupeKey: `focus:${endedAt}` });
      }
    },
  };
});
