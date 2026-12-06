"use client";

import { create } from "zustand";
import { isReadOnly, noteReadOnly } from "./store";

export type QuickAddSeed = { text?: string; dueDay?: string; projectId?: string | null; status?: string };

type UI = {
  taskId: string | null;
  quickAdd: QuickAddSeed | null;
  commandOpen: boolean;
  shortcutsOpen: boolean;
  /** A saved view to open when the task list next mounts (set by the command palette). */
  pendingView: string | null;
  sidebarCollapsed: boolean;
  openTask: (id: string | null) => void;
  openQuickAdd: (seed?: QuickAddSeed | null) => void;
  setCommandOpen: (v: boolean) => void;
  setShortcutsOpen: (v: boolean) => void;
  toggleSidebar: () => void;
};

/**
 * Where keyboard focus was when a task dialog opened, so closing it can put focus back there.
 * The dialog opens from app state rather than a Radix trigger, so Radix has nothing to return to.
 */
let taskReturnFocus: HTMLElement | null = null;

/** The element to refocus once the task dialog has closed (taken once). */
export function takeTaskReturnFocus(): HTMLElement | null {
  const el = taskReturnFocus;
  taskReturnFocus = null;
  return el;
}

export const useUI = create<UI>((set, get) => ({
  taskId: null,
  quickAdd: null,
  commandOpen: false,
  shortcutsOpen: false,
  pendingView: null,
  sidebarCollapsed: false,
  openTask: (taskId) => {
    // Only when a dialog opens from outside one; switching to a subtask keeps the original spot.
    if (taskId && !get().taskId && typeof document !== "undefined") {
      const active = document.activeElement;
      taskReturnFocus = active instanceof HTMLElement && active !== document.body ? active : null;
    }
    set({ taskId });
  },
  // Every way of starting a new task (buttons, calendar slots, the C shortcut) passes through here.
  openQuickAdd: (seed) => {
    if (seed !== null && isReadOnly()) return noteReadOnly();
    set({ quickAdd: seed === null ? null : (seed ?? {}) });
  },
  setCommandOpen: (commandOpen) => set({ commandOpen }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  toggleSidebar: () =>
    set((s) => {
      try {
        localStorage.setItem("taskflow:sidebar", s.sidebarCollapsed ? "0" : "1");
      } catch {}
      return { sidebarCollapsed: !s.sidebarCollapsed };
    }),
}));
