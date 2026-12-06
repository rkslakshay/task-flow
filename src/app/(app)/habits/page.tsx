"use client";

import { Writable } from "@/components/writable";
import { Archive, ChevronLeft, ChevronRight, Flame, MoreHorizontal, Pencil, Plus, Repeat, Trash2, Trophy } from "lucide-react";
import { readableOn } from "@/components/styles";
import { useMemo, useState } from "react";
import { HabitDialog } from "@/components/forms";
import { EntityIcon } from "@/components/icons";
import { Button, Card, CardHeader, cn, Confirm, Empty, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, PageHeader, Progress, Stat } from "@/components/ui";
import { nowIso } from "@/lib/client/actions";
import { dispatch, useData, useReadOnly } from "@/lib/client/store";
import { addDaysKey, format, fromKey, lastNDays, todayKey, weekStartKey } from "@/lib/dates";
import { habitStats } from "@/lib/habits";
import type { Habit, HabitLog } from "@/lib/types";

const toggle = (habitId: string, date: string, done: boolean) => dispatch({ type: "habit.log", habitId, date, done });

function HabitCalendar({ habit, logs, weekStart }: { habit: Habit; logs: HabitLog[]; weekStart: number }) {
  // A read-only demo account sees its history but can't tick days.
  const readOnly = useReadOnly();
  const today = todayKey();
  const [monthOffset, setMonthOffset] = useState(0);
  const [y, m] = today.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + monthOffset, 1)).toISOString().slice(0, 10);
  const start = weekStartKey(first, weekStart);
  const days = Array.from({ length: 42 }, (_, i) => addDaysKey(start, i));
  const month = first.slice(0, 7);
  const set = useMemo(() => new Set(logs.filter((l) => l.habitId === habit.id).map((l) => l.date)), [logs, habit.id]);
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[13px] font-medium">{format(fromKey(first), "MMMM yyyy")}</p>
        <div className="flex">
          <Button size="iconSm" variant="ghost" aria-label="Previous month" onClick={() => setMonthOffset(monthOffset - 1)}><ChevronLeft /></Button>
          <Button size="iconSm" variant="ghost" aria-label="Next month" disabled={monthOffset >= 0} onClick={() => setMonthOffset(monthOffset + 1)}><ChevronRight /></Button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {days.slice(0, 7).map((d) => <span key={d} className="text-center text-[10px] text-faint">{format(fromKey(d), "EEEEE")}</span>)}
        {days.map((d) => {
          const done = set.has(d);
          const future = d > today;
          return (
            <button
              key={d}
              type="button"
              disabled={future || readOnly}
              aria-label={`${format(fromKey(d), "MMMM d")}: ${done ? "done" : "not done"}`}
              aria-pressed={done}
              onClick={() => toggle(habit.id, d, !done)}
              className={cn("tabular aspect-square rounded-md text-[11px] transition-colors", d.slice(0, 7) !== month && "opacity-35", future ? "cursor-default text-faint" : readOnly ? "cursor-default" : "hover:ring-1 hover:ring-line-strong", !done && "bg-surface-2/60 text-muted", d === today && "ring-1 ring-ink/40")}
              style={done ? { background: habit.color, color: readableOn(habit.color) } : undefined}
            >
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function HabitCard({ habit, logs, weekStart, selected, onSelect }: { habit: Habit; logs: HabitLog[]; weekStart: number; selected: boolean; onSelect: () => void }) {
  const today = todayKey();
  const readOnly = useReadOnly();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const s = habitStats(habit, logs, today, weekStart);
  const week = lastNDays(7, today);
  const logged = useMemo(() => new Set(logs.filter((l) => l.habitId === habit.id).map((l) => l.date)), [logs, habit.id]);
  return (
    <Card data-testid="habit-card" className={cn("cursor-pointer p-3.5 transition-colors", selected && "border-line-strong")} onClick={onSelect}>
      <div className="flex items-center gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg" style={{ background: `${habit.color}1f`, color: habit.color }}><EntityIcon name={habit.icon} className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[13px] font-medium"><button type="button" aria-label={`Show calendar for ${habit.name}`} className="max-w-full truncate text-left" onClick={(e) => { e.stopPropagation(); onSelect(); }}>{habit.name}</button></h3>
          <p className="text-xs text-faint">{habit.frequency === "daily" ? "Every day" : `${s.thisWeek} of ${habit.weeklyTarget} this week`}</p>
        </div>
        <span className="tabular flex items-center gap-1 text-[13px] font-medium" aria-label={`Current streak ${s.current} ${s.unit}`}><Flame className="size-3.5 text-accent" />{s.current}</span>
        <Writable><Menu>
          <MenuTrigger asChild><Button size="iconSm" variant="ghost" aria-label={`Actions for ${habit.name}`} onClick={(e) => e.stopPropagation()}><MoreHorizontal /></Button></MenuTrigger>
          <MenuContent onClick={(e) => e.stopPropagation()}>
            <MenuItem onSelect={() => setEditing(true)}><Pencil /> Edit</MenuItem>
            <MenuItem onSelect={() => dispatch({ type: "habit.update", id: habit.id, patch: { archivedAt: nowIso() } })}><Archive /> Archive</MenuItem>
            <MenuSeparator />
            <MenuItem danger onSelect={() => setConfirm(true)}><Trash2 /> Delete</MenuItem>
          </MenuContent>
        </Menu></Writable>
      </div>
      <div className="mt-3 grid grid-cols-7 gap-1" onClick={(e) => e.stopPropagation()}>
        {week.map((d) => {
          const done = logged.has(d);
          return (
            <button key={d} type="button" disabled={readOnly} aria-pressed={done} aria-label={`${habit.name} on ${format(fromKey(d), "EEEE")}`} onClick={() => toggle(habit.id, d, !done)} className={cn("flex flex-col items-center gap-1 rounded-lg py-1.5 transition-colors", readOnly ? "cursor-default" : "hover:bg-surface-2", d === today && "bg-surface-2/70")}>
              <span className="text-[10px] text-faint">{format(fromKey(d), "EEEEE")}</span>
              <span className={cn("size-5 rounded-full border transition-colors")} style={done ? { background: habit.color, borderColor: habit.color } : { borderColor: "var(--border-strong)" }} />
            </button>
          );
        })}
      </div>
      <div onClick={(e) => e.stopPropagation()}>
        <HabitDialog open={editing} onOpenChange={setEditing} habit={habit} />
        <Confirm open={confirm} onOpenChange={setConfirm} title="Delete this habit?" body={`"${habit.name}" and its whole history will be permanently deleted. Archive it to keep the history.`} onConfirm={() => dispatch({ type: "habit.delete", id: habit.id })} />
      </div>
    </Card>
  );
}

export default function HabitsPage() {
  const habits = useData((d) => d.habits);
  const logs = useData((d) => d.habitLogs);
  const weekStart = useData((d) => d.user.settings.weekStart);
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const active = useMemo(() => habits.filter((h) => !h.archivedAt), [habits]);
  const archived = useMemo(() => habits.filter((h) => h.archivedAt), [habits]);
  const selected = active.find((h) => h.id === selectedId) ?? active[0];
  const today = todayKey();
  const doneToday = active.filter((h) => logs.some((l) => l.habitId === h.id && l.date === today)).length;
  const stats = useMemo(() => active.map((h) => ({ h, s: habitStats(h, logs, today, weekStart) })), [active, logs, today, weekStart]);
  const bestStreak = stats.reduce((m, x) => Math.max(m, x.s.longest), 0);
  const avg = stats.length ? Math.round((stats.reduce((m, x) => m + x.s.consistency, 0) / stats.length) * 100) : 0;
  const sel = selected ? habitStats(selected, logs, today, weekStart) : null;

  return (
    <>
      <PageHeader title="Habits" subtitle="Small things, repeated." actions={<Writable><Button variant="primary" onClick={() => setCreating(true)}><Plus /> New habit</Button></Writable>} />
      {active.length ? (
        <>
          <div className="mb-4 grid grid-cols-3 gap-3">
            <Stat label="Done today" value={`${doneToday}/${active.length}`} icon={<Repeat />} />
            <Stat label="Consistency" value={`${avg}%`} icon={<Flame />} hint="Last 30 days" />
            <Stat label="Best streak" value={bestStreak} icon={<Trophy />} />
          </div>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="grid content-start gap-3 sm:grid-cols-2">
              {active.map((h) => <HabitCard key={h.id} habit={h} logs={logs} weekStart={weekStart} selected={selected?.id === h.id} onSelect={() => setSelectedId(h.id)} />)}
            </div>
            {selected && sel && (
              <Card className="self-start">
                <CardHeader title={selected.name} subtitle={<Writable fallback="History for this habit (read-only demo)">Click any past day to correct it</Writable>} />
                <div className="px-4 pb-4">
                  <HabitCalendar key={selected.id} habit={selected} logs={logs} weekStart={weekStart} />
                  <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
                    <div><dt className="text-[11px] text-faint">Current</dt><dd className="tabular text-lg font-semibold">{sel.current}</dd></div>
                    <div><dt className="text-[11px] text-faint">Longest</dt><dd className="tabular text-lg font-semibold">{sel.longest}</dd></div>
                    <div><dt className="text-[11px] text-faint">Total</dt><dd className="tabular text-lg font-semibold">{sel.total}</dd></div>
                  </dl>
                  <div className="mt-3">
                    <div className="mb-1 flex justify-between text-xs text-muted"><span>Consistency</span><span className="tabular">{Math.round(sel.consistency * 100)}%</span></div>
                    <Progress value={sel.consistency * 100} color={selected.color} label="Consistency" />
                  </div>
                </div>
              </Card>
            )}
          </div>
        </>
      ) : (
        <Card><Empty icon={<Repeat />} title="No habits yet" body="Pick something small you can do daily or a few times a week." action={<Writable><Button variant="primary" onClick={() => setCreating(true)}>Create your first habit</Button></Writable>} /></Card>
      )}
      {archived.length > 0 && (
        <details className="mt-4 text-[13px]">
          <summary className="text-muted">Archived ({archived.length})</summary>
          <ul className="mt-2 space-y-1">
            {archived.map((h) => (
              <li key={h.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-1.5">
                <span className="truncate text-muted">{h.name}</span>
                <Writable><Button size="sm" variant="ghost" onClick={() => dispatch({ type: "habit.update", id: h.id, patch: { archivedAt: null } })}>Restore</Button></Writable>
              </li>
            ))}
          </ul>
        </details>
      )}
      <HabitDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}
