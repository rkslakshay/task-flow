"use client";

import { Check, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, buttonStyles, Card, cn, Progress } from "@/components/ui";
import { dispatch, useData } from "@/lib/client/store";
import { useUI } from "@/lib/client/ui-store";

type Step = { id: string; title: string; hint: string; done: boolean; action: { label: string; href?: string; onClick?: () => void } };

/**
 * First-run checklist. Each step ticks itself from real data, so it can never claim
 * something was done that was not. Dismissing it is saved with the account.
 */
export function GetStarted() {
  const dismissed = useData((d) => d.user.settings.onboardingDismissed);
  const hasTask = useData((d) => d.tasks.some((t) => !t.parentId));
  const hasProject = useData((d) => d.projects.length > 0);
  const scheduled = useData((d) => d.tasks.some((t) => t.startAt || t.dueAt));
  const hasHabit = useData((d) => d.habits.length > 0);
  const focused = useData((d) => d.focusSessions.some((f) => f.completed));
  const [backedUp, setBackedUp] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setBackedUp(!!localStorage.getItem("taskflow:last-backup"));
    } catch {}
  }, []);

  if (dismissed) return null;
  const steps: Step[] = [
    { id: "task", title: "Capture a task in plain words", hint: "Try: “Call the bank tomorrow at 10am, high priority”.", done: hasTask, action: { label: "Try an example", onClick: () => useUI.getState().openQuickAdd({ text: "Plan my week tomorrow at 9am, high priority" }) } },
    { id: "date", title: "Give a task a date", hint: "Dated work shows on the calendar and in the Day Planner.", done: scheduled, action: { label: "Open calendar", href: "/calendar" } },
    { id: "project", title: "Group work into a project", hint: "Projects track progress and deadlines.", done: hasProject, action: { label: "New project", href: "/projects" } },
    { id: "habit", title: "Start a habit", hint: "Small daily or weekly routines, with streaks.", done: hasHabit, action: { label: "Add a habit", href: "/habits" } },
    { id: "focus", title: "Finish a focus session", hint: "A timed session, linked to a task if you like.", done: focused, action: { label: "Open focus", href: "/focus" } },
    { id: "backup", title: "Download a backup", hint: "Your data lives on this computer, so keep a copy elsewhere.", done: backedUp, action: { label: "Go to backup", href: "/settings#backup" } },
  ];
  const done = steps.filter((s) => s.done).length;
  const dismiss = () => dispatch({ type: "settings.update", settings: { onboardingDismissed: true } });

  return (
    <Card data-testid="get-started" className="p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-medium">{done === steps.length ? "You are all set up" : "Get started with TaskFlow"}</h2>
          <p className="mt-0.5 text-xs text-faint">{done} of {steps.length} done. Each step ticks itself off as you use the app.</p>
        </div>
        <Button size="iconSm" variant="ghost" aria-label="Dismiss the getting-started checklist" onClick={dismiss}><X /></Button>
      </div>
      <Progress className="my-3" value={(done / steps.length) * 100} label="Getting started progress" />
      <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        {steps.map((s) => (
          <li key={s.id} data-done={s.done || undefined} className="flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5">
            <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border", s.done ? "border-accent bg-accent text-accent-fg" : "border-line-strong")} aria-hidden="true">
              {s.done && <Check className="size-3" strokeWidth={3} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className={cn("block truncate text-[13px]", s.done && "text-faint line-through")}>
                <span className="sr-only">{s.done ? "Done: " : "To do: "}</span>
                {s.title}
              </span>
              {!s.done && <span className="block truncate text-xs text-faint">{s.hint}</span>}
            </span>
            {!s.done &&
              (s.action.href ? (
                <Link href={s.action.href} className={buttonStyles({ size: "sm", variant: "ghost" })}>{s.action.label}</Link>
              ) : (
                <Button size="sm" variant="ghost" onClick={s.action.onClick}>{s.action.label}</Button>
              ))}
          </li>
        ))}
      </ul>
      {done === steps.length && <Button className="mt-3" size="sm" onClick={dismiss}>Hide this</Button>}
    </Card>
  );
}
