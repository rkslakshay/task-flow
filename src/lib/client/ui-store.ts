"use client";

import { create } from "zustand";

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

export const useUI = create<UI>((set) => ({
  taskId: null,
  quickAdd: null,
  commandOpen: false,
  shortcutsOpen: false,
  pendingView: null,
  sidebarCollapsed: false,
  openTask: (taskId) => set({ taskId }),
  openQuickAdd: (seed) => set({ quickAdd: seed === null ? null : (seed ?? {}) }),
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
