"use client";

import { CalendarClock, Check, CheckSquare, FolderKanban, HardDriveDownload, Repeat, Timer, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, buttonStyles, Card, cn, Progress } from "@/components/ui";
import { useFocus } from "@/lib/client/focus-store";
import { useHostedDatabase } from "@/lib/client/storage-mode";
import { dispatch, useData } from "@/lib/client/store";
import { useUI } from "@/lib/client/ui-store";

type Step = { id: string; icon: LucideIcon; title: string; hint: string; done: boolean; action: { label: string; href?: string; onClick?: () => void } };

/** Where the backup step says the data lives: a local SQLite file, or this copy's hosted database. */
export const backupHint = (hosted: boolean) =>
  hosted ? "Your data is kept in this copy's hosted database. A backup gives you your own copy." : "Your data lives on this computer, so keep a copy elsewhere.";

export const showGetStarted = () => dispatch({ type: "settings.update", settings: { onboardingDismissed: false } });
const hideGetStarted = () => dispatch({ type: "settings.update", settings: { onboardingDismissed: true } });

/**
 * Optional first-run checklist on the dashboard: the five core habits of the app, plus a
 * backup. Each step ticks itself from real data, so it can never claim something was done
 * that was not. Dismissing it is saved with the account; Settings and the command palette
 * bring it back.
 */
export function GetStarted() {
  const dismissed = useData((d) => d.user.settings.onboardingDismissed);
  const hasTask = useData((d) => d.tasks.some((t) => !t.parentId));
  const hasProject = useData((d) => d.projects.length > 0);
  // Applying the Day Planner (or placing a task on the calendar) gives it a start time.
  const planned = useData((d) => d.tasks.some((t) => t.startAt && !t.parentId));
  const focusStarted = useFocus((f) => f.running || !!f.startedAt);
  const focused = useData((d) => d.focusSessions.length > 0);
  const tracked = useData((d) => d.habitLogs.length > 0);
  const hasHabit = useData((d) => d.habits.length > 0);
  const hosted = useHostedDatabase();
  const [backedUp, setBackedUp] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setBackedUp(!!localStorage.getItem("taskflow:last-backup"));
    } catch {}
  }, []);

  if (dismissed) return null;
  const steps: Step[] = [
    {
      id: "task",
      icon: CheckSquare,
      title: "Create a task",
      hint: "Write it as you would say it: “Call the bank tomorrow at 10am, high priority”.",
      done: hasTask,
      action: { label: "Try an example", onClick: () => useUI.getState().openQuickAdd({ text: "Plan my week tomorrow at 9am, high priority" }) },
    },
    { id: "project", icon: FolderKanban, title: "Create a project", hint: "Group related tasks and follow their progress and deadline.", done: hasProject, action: { label: "New project", href: "/projects" } },
    { id: "plan", icon: CalendarClock, title: "Plan your day", hint: "The Day Planner suggests an order that fits your working hours.", done: planned, action: { label: "Open planner", href: "/planner" } },
    { id: "focus", icon: Timer, title: "Start a focus session", hint: "A 25-minute timer, linked to a task if you like.", done: focused || focusStarted, action: { label: "Open focus", href: "/focus" } },
    { id: "habit", icon: Repeat, title: "Track a habit", hint: hasHabit ? "Tick one off for today on the Habits page." : "Add a small daily routine, then tick it off.", done: tracked, action: { label: hasHabit ? "Open habits" : "Add a habit", href: "/habits" } },
    { id: "backup", icon: HardDriveDownload, title: "Download a backup", hint: backupHint(hosted), done: backedUp, action: { label: "Go to backup", href: "/settings#backup" } },
  ];
  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);

  return (
    <Card data-testid="get-started" className="p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-medium">{done === steps.length ? "You are all set up" : "Get started with TaskFlow"}</h2>
          <p className="mt-0.5 text-xs text-faint">
            {done} of {steps.length} done. Steps tick themselves off as you use the app. Optional: hide this any time and bring it back from Settings.
          </p>
        </div>
        <Button size="iconSm" variant="ghost" aria-label="Dismiss the getting-started checklist" onClick={hideGetStarted}><X /></Button>
      </div>
      <Progress className="my-3" value={(done / steps.length) * 100} label="Getting started progress" />
      <ol className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        {steps.map((s) => (
          <li key={s.id} data-done={s.done || undefined} className={cn("flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5", s === next && "bg-surface-2")}>
            <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border", s.done ? "border-success-strong bg-success-strong text-success-fg" : "border-line-strong text-faint")} aria-hidden="true">
              {s.done ? <Check className="size-3.5" strokeWidth={3} /> : <s.icon className="size-3.5" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className={cn("block truncate text-[13px]", s.done && "text-faint line-through")}>
                <span className="sr-only">{s.done ? "Done: " : "To do: "}</span>
                {s.title}
              </span>
              {!s.done && <span className="block truncate text-xs text-faint" title={s.hint}>{s.hint}</span>}
            </span>
            {!s.done &&
              (s.action.href ? (
                <Link href={s.action.href} className={buttonStyles({ size: "sm", variant: s === next ? "secondary" : "ghost" })}>{s.action.label}</Link>
              ) : (
                <Button size="sm" variant={s === next ? "secondary" : "ghost"} onClick={s.action.onClick}>{s.action.label}</Button>
              ))}
          </li>
        ))}
      </ol>
      {done === steps.length && <Button className="mt-3" size="sm" onClick={hideGetStarted}>Hide this</Button>}
    </Card>
  );
}
