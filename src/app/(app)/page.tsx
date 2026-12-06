"use client";

import { AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, Circle, Clock, Flame, History, Repeat, Sparkles, Timer } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { BarsChart, ProgressRing } from "@/components/charts";
import { EntityIcon } from "@/components/icons";
import { GetStarted } from "@/components/onboarding";
import { SmartCapture } from "@/components/tasks/smart-capture";
import { TaskRow } from "@/components/tasks/task-row";
import { buttonStyles, Card, CardHeader, cn, Empty, Stat } from "@/components/ui";
import { dailyCompletion, focusStats, overdueTasks, productivityStreak } from "@/lib/analytics";
import { dispatch, useData, useReadOnly } from "@/lib/client/store";
import { addDaysKey, at, dayKey, dueDay, format, formatMinutes, now, todayKey } from "@/lib/dates";
import { habitDueToday, habitStats } from "@/lib/habits";
import { openTasks, scoreTask } from "@/lib/planner";

function greeting(hour: number) {
  if (hour < 5) return "Burning the midnight oil";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function timeAgo(iso: string) {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (mins < 1440) return `${Math.round(mins / 60)}h ago`;
  return format(at(iso), "MMM d");
}

export default function Dashboard() {
  const tasks = useData((d) => d.tasks);
  const user = useData((d) => d.user);
  const habits = useData((d) => d.habits);
  const logs = useData((d) => d.habitLogs);
  const focus = useData((d) => d.focusSessions);
  const activity = useData((d) => d.activity);
  const today = todayKey();
  const settings = user.settings;

  const m = useMemo(() => {
    const open = openTasks(tasks);
    const top = tasks.filter((t) => !t.parentId && !t.archivedAt);
    const doneToday = top.filter((t) => t.completedAt && dayKey(t.completedAt) === today);
    const dueToday = open.filter((t) => dueDay(t) === today);
    const overdue = overdueTasks(tasks);
    const planned = doneToday.length + dueToday.length + overdue.filter((t) => dueDay(t) !== today).length;
    const week = addDaysKey(today, 7);
    const upcoming = open
      .filter((t) => {
        const d = dueDay(t);
        return d && d > today && d <= week;
      })
      .sort((a, b) => a.dueAt!.localeCompare(b.dueAt!))
      .slice(0, 5);
    const priorities = open
      .map((t) => scoreTask(t, today, settings))
      .filter((s) => s.score >= 30)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((s) => s.task);
    return {
      pending: open.length,
      doneToday: doneToday.length,
      overdue,
      progress: planned ? (doneToday.length / planned) * 100 : doneToday.length ? 100 : 0,
      planned,
      upcoming,
      priorities,
      chart: dailyCompletion(tasks, today, 7),
      streak: productivityStreak(tasks, today),
    };
  }, [tasks, today, settings]);

  const f = useMemo(() => focusStats(focus, today), [focus, today]);
  // A read-only demo account sees today's habits but can't tick them.
  const readOnly = useReadOnly();
  const activeHabits = useMemo(() => habits.filter((h) => !h.archivedAt), [habits]);
  const firstName = user.name.split(/\s+/)[0];
  const clock = now();

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-4 pb-1">
        <div>
          <p className="text-[13px] text-muted">{format(clock, "EEEE, MMMM d")}</p>
          <h1 className="mt-0.5 font-display text-[2.25rem] leading-tight">
            {greeting(clock.getHours())}, {firstName}
          </h1>
        </div>
        {m.streak.current > 0 && (
          <span className="flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs text-muted">
            <Flame className="size-3.5 text-accent" /> {m.streak.current}-day streak
          </span>
        )}
      </header>

      <Card className="p-4">
        <SmartCapture inbox />
      </Card>

      <GetStarted />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Card className="col-span-2 flex items-center gap-4 p-4 lg:col-span-1 lg:flex-col lg:items-start lg:gap-2">
          <ProgressRing value={m.progress} label="Daily progress" />
          <div>
            <p className="text-[13px] font-medium">Daily progress</p>
            <p className="text-xs text-faint">{m.planned ? `${m.doneToday} of ${m.planned} planned done` : "Nothing planned today"}</p>
          </div>
        </Card>
        <Stat label="Completed today" value={m.doneToday} icon={<CheckCircle2 />} hint={`Best streak: ${m.streak.longest} days`} />
        <Stat label="Pending" value={m.pending} icon={<Circle />} hint="Open tasks" />
        <Stat label="Overdue" value={m.overdue.length} icon={<AlertTriangle />} tone={m.overdue.length ? "var(--danger)" : undefined} hint={m.overdue.length ? "Needs attention" : "All on track"} />
        <Stat label="Focus today" value={formatMinutes(f.todayMinutes)} icon={<Timer />} hint={`${f.todaySessions} session${f.todaySessions === 1 ? "" : "s"} completed`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader
            title="Today's priorities"
            subtitle="Ranked by deadline and importance"
            action={<Link href="/planner" className="flex items-center gap-1 text-xs text-muted hover:text-ink">Plan day <ArrowRight className="size-3" /></Link>}
          />
          {m.priorities.length ? (
            <div className="divide-y divide-line pb-1">
              {m.priorities.map((t) => <TaskRow key={t.id} task={t} />)}
            </div>
          ) : (
            <Empty icon={<Sparkles />} title="Nothing pressing" body="Tasks with close deadlines or high priority will surface here." />
          )}
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Tasks completed" subtitle="Last 7 days" action={<Link href="/analytics" className="flex items-center gap-1 text-xs text-muted hover:text-ink">Analytics <ArrowRight className="size-3" /></Link>} />
          <div className="px-3 pb-3">
            <BarsChart data={m.chart} xKey="label" series={[{ key: "completed", name: "Completed" }]} height={190} caption="Tasks completed per day over the last 7 days" gridLabels={0} />
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Upcoming deadlines" subtitle="Next 7 days" action={<CalendarClock className="size-3.5 text-faint" />} />
          {m.upcoming.length ? (
            <div className="divide-y divide-line pb-1">
              {m.upcoming.map((t) => <TaskRow key={t.id} task={t} compact />)}
            </div>
          ) : (
            <Empty className="py-8" icon={<CalendarClock />} title="A clear week ahead" />
          )}
        </Card>
        <Card>
          <CardHeader title="Habits today" action={<Link href="/habits" className="flex items-center gap-1 text-xs text-muted hover:text-ink">All <ArrowRight className="size-3" /></Link>} />
          {activeHabits.length ? (
            <ul className="space-y-px px-2 pb-2">
              {activeHabits.slice(0, 6).map((h) => {
                const done = logs.some((l) => l.habitId === h.id && l.date === today);
                const s = habitStats(h, logs, today, settings.weekStart);
                const openToday = habitDueToday(h, logs, today, settings.weekStart);
                return (
                  <li key={h.id}>
                    <button
                      type="button"
                      aria-pressed={done}
                      disabled={readOnly}
                      onClick={() => dispatch({ type: "habit.log", habitId: h.id, date: today, done: !done })}
                      className={cn("flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors", readOnly ? "cursor-default" : "hover:bg-surface-2")}
                    >
                      <span className={cn("flex size-7 items-center justify-center rounded-lg border transition-colors")} style={{ borderColor: `${h.color}55`, background: done ? h.color : `${h.color}14`, color: done ? "#0b0c0e" : h.color }}>
                        <EntityIcon name={h.icon} className="size-3.5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px]">{h.name}</span>
                        <span className="block text-xs text-faint">{done ? "Done today" : openToday ? "Open" : `${s.thisWeek}/${h.weeklyTarget} this week`}</span>
                      </span>
                      <span className="tabular flex items-center gap-1 text-xs text-muted"><Flame className="size-3 text-accent" />{s.current}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty className="py-8" icon={<Repeat />} title="No habits yet" action={<Link href="/habits" className={buttonStyles({ size: "sm" })}>Create a habit</Link>} />
          )}
        </Card>
        <Card>
          <CardHeader title="Recent activity" />
          {activity.length ? (
            <ul className="space-y-2 px-4 pb-3.5">
              {activity.slice(0, 7).map((a) => (
                <li key={a.id} className="flex items-baseline gap-2 text-xs">
                  <Clock className="size-3 shrink-0 translate-y-0.5 text-faint" />
                  <span className="min-w-0 flex-1 truncate text-muted">
                    {a.verb.charAt(0).toUpperCase() + a.verb.slice(1)} <span className="text-ink">{a.title}</span>
                  </span>
                  <span className="tabular shrink-0 text-faint">{timeAgo(a.createdAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty className="py-8" icon={<History />} title="No activity yet" body="Your completed work will appear here." />
          )}
        </Card>
      </div>
    </div>
  );
}
