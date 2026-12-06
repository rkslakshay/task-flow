"use client";

import { Command } from "cmdk";
import { Bookmark, CalendarClock, CircleCheckBig, CheckSquare, FolderKanban, Goal, Keyboard, Moon, Plus, Repeat, Sun, Timer } from "lucide-react";
import { overdueTasks } from "@/lib/analytics";
import { rescheduleOverdue } from "@/lib/client/actions";
import { addDaysKey, todayKey } from "@/lib/dates";
import { useRouter } from "next/navigation";
import { Dialog as RDialog } from "radix-ui";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Dialog } from "@/components/ui";
import { useFocus } from "@/lib/client/focus-store";
import { dispatch, getData, useData, useReadOnly } from "@/lib/client/store";
import { useUI } from "@/lib/client/ui-store";
import { ALL_NAV, NAV_GROW, NAV_MAIN, NAV_OTHER } from "./nav";

function Item({ value, onSelect, icon, children, meta }: { value: string; onSelect: () => void; icon: ReactNode; children: ReactNode; meta?: ReactNode }) {
  return (
    <Command.Item value={value} onSelect={onSelect} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted">
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {meta ? <span className="text-xs text-faint">{meta}</span> : null}
    </Command.Item>
  );
}

export function CommandPalette() {
  const open = useUI((s) => s.commandOpen);
  const setOpen = useUI((s) => s.setCommandOpen);
  const router = useRouter();
  const allTasks = useData((d) => d.tasks);
  const projects = useData((d) => d.projects);
  const habits = useData((d) => d.habits);
  const goals = useData((d) => d.goals);
  const theme = useData((d) => d.user.settings.theme);
  const views = useData((d) => d.user.settings.savedViews ?? []);
  // A shared demo account offers no actions that change data: they would only be refused.
  const readOnly = useReadOnly();
  const overdueCount = useMemo(() => (open && !readOnly ? overdueTasks(allTasks).length : 0), [open, readOnly, allTasks]);
  const [query, setQuery] = useState("");
  // Searched here, then capped, so every task is findable without rendering thousands of options.
  const tasks = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return allTasks.filter((t) => !t.parentId && words.every((w) => t.title.toLowerCase().includes(w))).slice(0, 40);
  }, [allTasks, query]);
  const run = (fn: () => void) => {
    setOpen(false);
    setQuery("");
    fn();
  };
  const go = (href: string) => run(() => router.push(href));
  const searching = query.trim().length > 0;

  return (
    <RDialog.Root open={open} onOpenChange={(v) => { setOpen(v); if (!v) setQuery(""); }}>
      <RDialog.Portal>
        <RDialog.Overlay className="anim-overlay fixed inset-0 z-50 bg-[rgb(36_37_31/0.5)] backdrop-blur-[2px]" />
        <RDialog.Content aria-describedby={undefined} className="anim-in fixed top-[8dvh] left-1/2 z-50 w-[calc(100%-24px)] max-w-xl -translate-x-1/2 overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-float focus:outline-none sm:top-[14dvh]">
          <RDialog.Title className="sr-only">Command palette</RDialog.Title>
          <Command label="Command palette" loop>
            <Command.Input value={query} onValueChange={setQuery} placeholder="Search tasks, projects, habits, goals, or type a command" className="h-12 w-full border-b border-line bg-transparent px-4 text-sm placeholder:text-faint focus:outline-none" />
            <Command.List className="max-h-[60dvh] overflow-y-auto p-1.5 sm:max-h-96">
              <Command.Empty className="py-8 text-center text-[13px] text-muted">No results found.</Command.Empty>
              <Command.Group heading="Quick actions">
                {!readOnly && <Item value="new task create add" icon={<Plus />} onSelect={() => run(() => useUI.getState().openQuickAdd(searching ? { text: query } : undefined))} meta="C">New task</Item>}
                <Item value="start focus session pomodoro timer" icon={<Timer />} onSelect={() => run(() => { useFocus.getState().start(); router.push("/focus"); })}>Start focus session</Item>
                {/* The theme is an account setting, which a read-only demo account can't save. */}
                {!readOnly && <Item
                  value="toggle theme dark light mode appearance"
                  icon={theme === "light" ? <Moon /> : <Sun />}
                  onSelect={() => run(() => dispatch({ type: "settings.update", settings: { theme: getData().user.settings.theme === "light" ? "dark" : "light" } }))}
                >
                  Switch to {theme === "light" ? "dark" : "light"} mode
                </Item>}
                {!readOnly && <Item value="getting started checklist onboarding tour help" icon={<CircleCheckBig />} onSelect={() => run(() => { dispatch({ type: "settings.update", settings: { onboardingDismissed: false } }); router.push("/"); })}>Show getting-started checklist</Item>}
                <Item value="keyboard shortcuts help" icon={<Keyboard />} onSelect={() => run(() => useUI.getState().setShortcutsOpen(true))} meta="?">Keyboard shortcuts</Item>
                {overdueCount > 0 && (
                  <>
                    <Item value="reschedule overdue tasks move to today" icon={<CalendarClock />} onSelect={() => run(() => rescheduleOverdue(todayKey()))}>Move {overdueCount} overdue to today</Item>
                    <Item value="reschedule overdue tasks move to tomorrow" icon={<CalendarClock />} onSelect={() => run(() => rescheduleOverdue(addDaysKey(todayKey(), 1)))}>Move {overdueCount} overdue to tomorrow</Item>
                  </>
                )}
              </Command.Group>
              {views.length > 0 && (
                <Command.Group heading="Saved views">
                  {views.map((v) => (
                    <Item
                      key={v.id}
                      value={`view ${v.name} ${v.id}`}
                      icon={<Bookmark />}
                      onSelect={() =>
                        run(() => {
                          if (location.pathname === "/tasks") window.dispatchEvent(new CustomEvent("taskflow:apply-view", { detail: v.id }));
                          else {
                            useUI.setState({ pendingView: v.id });
                            router.push(`/tasks?view=${v.id}`);
                          }
                        })
                      }
                    >
                      {v.name}
                    </Item>
                  ))}
                </Command.Group>
              )}
              <Command.Group heading="Go to">
                {[...NAV_MAIN, ...NAV_GROW, ...NAV_OTHER].map((n) => (
                  <Item key={n.href} value={`go to ${n.label}`} icon={<n.icon />} onSelect={() => go(n.href)} meta={n.shortcut}>{n.label}</Item>
                ))}
              </Command.Group>
              {searching && (
                <>
                  <Command.Group heading="Tasks">
                    {tasks.map((t) => (
                      <Item key={t.id} value={`task ${t.title} ${t.id}`} icon={<CheckSquare />} onSelect={() => run(() => useUI.getState().openTask(t.id))} meta={t.status === "done" ? "Done" : t.archivedAt ? "Archived" : undefined}>{t.title}</Item>
                    ))}
                  </Command.Group>
                  <Command.Group heading="Projects">
                    {projects.map((p) => (
                      <Item key={p.id} value={`project ${p.name} ${p.id}`} icon={<FolderKanban />} onSelect={() => go(`/projects/${p.id}`)}>{p.name}</Item>
                    ))}
                  </Command.Group>
                  <Command.Group heading="Habits">
                    {habits.map((h) => (
                      <Item key={h.id} value={`habit ${h.name} ${h.id}`} icon={<Repeat />} onSelect={() => go("/habits")}>{h.name}</Item>
                    ))}
                  </Command.Group>
                  <Command.Group heading="Goals">
                    {goals.map((g) => (
                      <Item key={g.id} value={`goal ${g.title} ${g.id}`} icon={<Goal />} onSelect={() => go("/goals")}>{g.title}</Item>
                    ))}
                  </Command.Group>
                </>
              )}
            </Command.List>
          </Command>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

const SHORTCUTS: [string, string][] = [
  ["Ctrl / Cmd + K", "Command palette and search"],
  ["C", "New task"],
  ["?", "This list"],
  ["J / K", "Task list: move down / up"],
  ["Enter or O", "Task list: open the highlighted task"],
  ["X", "Task list: complete or reopen it"],
  ["Delete", "Task list: delete it (undo in the toast)"],
  ["/", "Task list: search"],
  ["← / →", "Calendar: previous / next"],
  ["T", "Calendar: today"],
  ["M / W / D", "Calendar: month, week or day view"],
  ...ALL_NAV.map((n): [string, string] => [n.shortcut ?? "", `Go to ${n.label}`]),
];

export function ShortcutsDialog() {
  const open = useUI((s) => s.shortcutsOpen);
  const setOpen = useUI((s) => s.setShortcutsOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Keyboard shortcuts">
      <ul className="divide-y divide-line">
        {SHORTCUTS.map(([keys, label]) => (
          <li key={label} className="flex items-center justify-between py-1.5 text-[13px]">
            <span className="text-muted">{label}</span>
            <kbd className="rounded border border-line-strong bg-surface-2 px-1.5 py-0.5 font-mono text-[11px]">{keys}</kbd>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

export function useGlobalShortcuts() {
  const router = useRouter();
  useEffect(() => {
    let pendingG = 0;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        const ui = useUI.getState();
        ui.setCommandOpen(!ui.commandOpen);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement;
      if (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return;
      const ui = useUI.getState();
      if (ui.commandOpen || ui.quickAdd || ui.taskId || document.querySelector('[role="dialog"]')) return;

      if (pendingG && Date.now() - pendingG < 1200) {
        pendingG = 0;
        const target = ALL_NAV.find((n) => n.shortcut === `G ${e.key.toUpperCase()}`);
        if (target) {
          e.preventDefault();
          router.push(target.href);
        }
        return;
      }
      if (e.key === "g") pendingG = Date.now();
      else if (e.key === "c") {
        e.preventDefault();
        ui.openQuickAdd();
      } else if (e.key === "?") ui.setShortcutsOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);
}
