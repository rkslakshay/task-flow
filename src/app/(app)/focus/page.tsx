"use client";

import { Writable } from "@/components/writable";
import { motion } from "motion/react";
import { Pause, Play, RotateCcw, SkipForward, Timer } from "lucide-react";
import { useMemo, useState } from "react";
import { BarsChart } from "@/components/charts";
import { Button, Card, CardHeader, cn, Empty, Input, PageHeader, Segmented, Select, Stat } from "@/components/ui";
import { focusByDay, focusStats } from "@/lib/analytics";
import { secondsLeft, useFocus, type FocusMode } from "@/lib/client/focus-store";
import { useData } from "@/lib/client/store";
import { at, format, formatMinutes, todayKey } from "@/lib/dates";

const NONE = "__none";
const MODE_LABEL: Record<FocusMode, string> = { work: "Focus", short: "Short break", long: "Long break" };

function TimerDial() {
  const running = useFocus((s) => s.running);
  const mode = useFocus((s) => s.mode);
  const planned = useFocus((s) => s.planned);
  useFocus((s) => s.tick);
  useFocus((s) => s.remaining);
  const left = secondsLeft(useFocus.getState());
  const fraction = planned ? left / planned : 0;
  const R = 112;
  const C = 2 * Math.PI * R;
  const color = mode === "work" ? "var(--accent)" : "var(--break)";
  return (
    <div className="relative mx-auto size-64">
      <svg viewBox="0 0 256 256" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="128" cy="128" r={R} fill="none" stroke="var(--surface-3)" strokeWidth="8" />
        <motion.circle cx="128" cy="128" r={R} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" strokeDasharray={C} animate={{ strokeDashoffset: C * (1 - fraction) }} transition={{ duration: 0.4, ease: "linear" }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <p data-testid="timer-display" role="timer" className="tabular text-[3.25rem] leading-none font-semibold tracking-tight">
          {String(Math.floor(left / 60)).padStart(2, "0")}:{String(left % 60).padStart(2, "0")}
        </p>
        <p className={cn("mt-2 text-[13px]", running ? "text-muted" : "text-faint")}>{MODE_LABEL[mode]}{running ? "" : left === planned ? " · ready" : " · paused"}</p>
      </div>
    </div>
  );
}

export default function FocusPage() {
  const focus = useFocus();
  const sessions = useData((d) => d.focusSessions);
  const tasks = useData((d) => d.tasks);
  const settings = useData((d) => d.user.settings);
  const [customMin, setCustomMin] = useState("45");
  const today = todayKey();
  const stats = useMemo(() => focusStats(sessions, today), [sessions, today]);
  const chart = useMemo(() => focusByDay(sessions, today, 7), [sessions, today]);
  const open = useMemo(() => tasks.filter((t) => !t.parentId && !t.archivedAt && t.status !== "done").sort((a, b) => b.priority - a.priority), [tasks]);
  const history = useMemo(() => [...sessions].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 12), [sessions]);
  const taskTitle = (id: string | null) => tasks.find((t) => t.id === id)?.title;
  const left = secondsLeft(focus);
  const untouched = left === focus.planned && !focus.running;

  return (
    <>
      <PageHeader title="Focus" subtitle={`Session ${(focus.cycle % settings.pomodoroLongEvery) + 1} of ${settings.pomodoroLongEvery} before a long break`} />
      <Writable fallback={<p data-testid="focus-read-only" className="mb-4 rounded-lg border border-line bg-surface-2/50 px-3 py-2 text-[13px] text-muted">The timer works as a preview: this shared demo account doesn&apos;t save focus sessions, so the history below stays as it is.</p>}>{null}</Writable>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card className="p-5 sm:p-7">
          <div className="mb-6 flex justify-center">
            <Segmented value={focus.mode} onChange={(m) => focus.setMode(m)} options={[{ value: "work", label: `Focus ${settings.pomodoroWork}m` }, { value: "short", label: `Short ${settings.pomodoroShort}m` }, { value: "long", label: `Long ${settings.pomodoroLong}m` }]} />
          </div>
          <TimerDial />
          <div className="mt-6 flex items-center justify-center gap-2">
            <Button size="icon" variant="ghost" aria-label="Reset timer" disabled={untouched} onClick={() => focus.reset()}><RotateCcw /></Button>
            {focus.running ? (
              <Button size="lg" className="w-32" onClick={() => focus.pause()}><Pause /> Pause</Button>
            ) : (
              <Button size="lg" variant="primary" className="w-32" onClick={() => focus.start()}><Play /> {untouched ? "Start" : "Resume"}</Button>
            )}
            <Button size="icon" variant="ghost" aria-label="Skip to next session" onClick={() => focus.skip()}><SkipForward /></Button>
          </div>
          <div className="mx-auto mt-6 grid max-w-md gap-3 sm:grid-cols-[1fr_auto]">
            <label className="block min-w-0">
              <span className="mb-1 block text-xs font-medium text-muted">Working on</span>
              <Select ariaLabel="Linked task" value={focus.taskId ?? NONE} onValueChange={(v) => focus.setTask(v === NONE ? null : v)} options={[{ value: NONE, label: "No specific task" }, ...open.slice(0, 100).map((t) => ({ value: t.id, label: t.title.slice(0, 60) }))]} />
            </label>
            <div>
              <span className="mb-1 block text-xs font-medium text-muted">Custom session</span>
              <div className="flex gap-1.5">
                <Input aria-label="Custom session minutes" type="number" min={1} max={180} className="w-20" value={customMin} onChange={(e) => setCustomMin(e.target.value)} />
                <Button disabled={focus.running || !Number(customMin)} onClick={() => focus.setCustom(Number(customMin))}>Set</Button>
              </div>
            </div>
          </div>
        </Card>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Today" value={formatMinutes(stats.todayMinutes)} hint={`${stats.todaySessions} completed`} />
            <Stat label="Last 7 days" value={formatMinutes(stats.weekMinutes)} hint={`${formatMinutes(stats.totalMinutes)} all time`} />
          </div>
          <Card>
            <CardHeader title="Daily focus time" subtitle="Minutes, last 7 days" />
            <div className="px-3 pb-3"><BarsChart data={chart} xKey="label" series={[{ key: "minutes", name: "Focus" }]} unit="m" height={140} caption="Minutes of focus per day" gridLabels={0} /></div>
          </Card>
        </div>
      </div>
      <Card className="mt-4">
        <CardHeader title="Focus history" />
        {history.length ? (
          <ul className="divide-y divide-line pb-1" data-testid="focus-history">
            {history.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-4 py-2 text-[13px]">
                <span className={cn("size-1.5 shrink-0 rounded-full", s.completed ? "bg-success-strong" : "bg-faint")} title={s.completed ? "Completed" : "Ended early"} />
                <span className="min-w-0 flex-1 truncate">{taskTitle(s.taskId) ?? (s.kind === "custom" ? "Custom session" : "Pomodoro")}</span>
                <span className="tabular shrink-0 text-xs text-muted">{formatMinutes(s.actualSeconds / 60)}</span>
                <span className="tabular hidden shrink-0 text-xs text-faint sm:inline">{format(at(s.startedAt), "MMM d, h:mm a")}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty className="py-8" icon={<Timer />} title="No sessions yet" body="Sessions of at least a minute are recorded here." />
        )}
      </Card>
    </>
  );
}
