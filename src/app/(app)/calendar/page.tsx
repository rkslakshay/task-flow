"use client";

import { Writable } from "@/components/writable";
import { DndContext, DragOverlay, KeyboardSensor, MouseSensor, pointerWithin, rectIntersection, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { CalendarOff, ChevronLeft, ChevronRight, Flag, GripVertical, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Card, cn, Empty, PageHeader, Segmented, Select } from "@/components/ui";
import { updateTask } from "@/lib/client/actions";
import { useData, useReadOnly } from "@/lib/client/store";
import { useUI } from "@/lib/client/ui-store";
import { addDaysKey, allDayIso, anchorDay, at, dueDay, format, formatMinutes, fromKey, isoAt, isOverdue, todayKey, weekStartKey } from "@/lib/dates";
import { minutesOf } from "@/lib/planner";
import { rescheduleTask } from "@/lib/task-utils";
import { PRIORITIES, priorityMeta, type Task } from "@/lib/types";

type View = "month" | "week" | "day";
const HOUR = 52;
const ANY = "__any";

const color = (t: Task, projects: { id: string; color: string }[]) => projects.find((p) => p.id === t.projectId)?.color ?? priorityMeta(t.priority).color;

/** A read-only demo account can open calendar items but never drag them: no listeners, no grab cursor. */
const NO_SENSORS: ReturnType<typeof useSensors> = [];

function Chip({ task, tint, showTime, overlay }: { task: Task; tint: string; showTime?: boolean; overlay?: boolean }) {
  const readOnly = useReadOnly();
  const fixed = overlay || readOnly;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id, disabled: fixed });
  const iso = task.startAt ?? task.dueAt;
  const done = task.status === "done";
  return (
    <button
      ref={overlay ? undefined : setNodeRef}
      type="button"
      data-testid="calendar-chip"
      onClick={(e) => {
        e.stopPropagation();
        useUI.getState().openTask(task.id);
      }}
      data-draggable={!fixed}
      className={cn("no-callout flex w-full touch-manipulation items-center gap-1 truncate rounded px-1.5 py-0.5 text-left text-[11px] leading-4 select-none", fixed ? "cursor-pointer" : "cursor-grab active:cursor-grabbing", isDragging && "opacity-30", done && "text-muted line-through", isOverdue(task) && "ring-1 ring-danger/60")}
      style={{ background: `${tint}26`, color: "var(--text)", borderLeft: `2px solid ${tint}` }}
      {...(fixed ? {} : attributes)}
      {...(fixed ? {} : listeners)}
    >
      {showTime && task.timed && iso ? <span className="tabular shrink-0 text-muted">{format(at(iso), "h:mma").toLowerCase()}</span> : null}
      <span className="truncate">{task.title}</span>
    </button>
  );
}

/** Marks a deadline on its own day when the work itself is scheduled on an earlier one. */
function DeadlineMarker({ task }: { task: Task }) {
  return (
    <button
      type="button"
      data-testid="calendar-deadline"
      aria-label={`Deadline: ${task.title}`}
      onClick={(e) => {
        e.stopPropagation();
        useUI.getState().openTask(task.id);
      }}
      className={cn("flex w-full items-center gap-1 truncate rounded px-1 text-left text-[11px] leading-4 text-muted hover:bg-surface-3", isOverdue(task) && "text-danger")}
    >
      <Flag className="size-2.5 shrink-0" />
      <span className="truncate">{task.title}</span>
    </button>
  );
}

function DayCell({ day, month, children, count, onOpenDay }: { day: string; month: string; children: React.ReactNode; count: number; onOpenDay: (day: string) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: `day:${day}` });
  const today = day === todayKey();
  return (
    <div
      ref={setNodeRef}
      data-testid={`day-${day}`}
      onClick={() => useUI.getState().openQuickAdd({ dueDay: day })}
      className={cn("min-h-16 cursor-pointer border-r border-b border-line p-1 transition-colors last:border-r-0 sm:min-h-24", day.slice(0, 7) !== month && "bg-surface-2/30", isOver && "bg-accent/10")}
    >
      <div className="mb-0.5 flex items-center justify-between px-0.5">
        <span className={cn("tabular flex size-5 items-center justify-center rounded-full text-[11px]", today ? "bg-accent font-semibold text-accent-fg" : day.slice(0, 7) === month ? "text-muted" : "text-faint")}>{Number(day.slice(8))}</span>
        {count > 3 && (
          <button type="button" aria-label={`Show all ${count} tasks on ${day}`} className="rounded px-1 text-[10px] text-muted hover:bg-surface-3 hover:text-ink" onClick={(e) => { e.stopPropagation(); onOpenDay(day); }}>
            +{count - 3}
          </button>
        )}
      </div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function MonthView({ anchor, tasksByDay, deadlinesByDay, weekStart, projects, onOpenDay }: { anchor: string; tasksByDay: Map<string, Task[]>; deadlinesByDay: Map<string, Task[]>; weekStart: number; projects: { id: string; color: string }[]; onOpenDay: (day: string) => void }) {
  const month = anchor.slice(0, 7);
  const first = weekStartKey(`${month}-01`, weekStart);
  const days = Array.from({ length: 42 }, (_, i) => addDaysKey(first, i));
  const weeks = days[35].slice(0, 7) === month ? 6 : 5;
  const heads = days.slice(0, 7);
  return (
    <Card className="overflow-hidden">
      <div className="grid grid-cols-7 border-b border-line">
        {heads.map((d) => (
          <div key={d} className="py-1.5 text-center text-[11px] font-medium text-faint">
            <span className="hidden sm:inline">{format(fromKey(d), "EEE")}</span>
            <span className="sm:hidden">{format(fromKey(d), "EEEEE")}</span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.slice(0, weeks * 7).map((d) => {
          const list = tasksByDay.get(d) ?? [];
          return (
            <DayCell key={d} day={d} month={month} count={list.length} onOpenDay={onOpenDay}>
              {list.slice(0, 3).map((t) => <Chip key={t.id} task={t} tint={color(t, projects)} showTime />)}
              {(deadlinesByDay.get(d) ?? []).slice(0, 2).map((t) => <DeadlineMarker key={`dl-${t.id}`} task={t} />)}
            </DayCell>
          );
        })}
      </div>
    </Card>
  );
}

function HourSlot({ day, hour, half }: { day: string; hour: number; half: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: `slot:${day}:${hour}:${half ? 30 : 0}` });
  return (
    <div
      ref={setNodeRef}
      data-testid={`slot-${day}-${hour}-${half ? 30 : 0}`}
      className={cn("transition-colors", half ? "border-b border-line" : "border-b border-dashed border-line/50", isOver && "bg-accent/20")}
      style={{ height: HOUR / 2 }}
      onClick={() => useUI.getState().openQuickAdd({ text: `at ${hour % 12 || 12}${half ? ":30" : ""}${hour < 12 ? "am" : "pm"}`, dueDay: day })}
    />
  );
}

const SNAP = 15;

/** Drop where the pointer is. The default picks whichever slot the dragged chip overlaps most, which can be the slot below. */
const dropUnderPointer: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : rectIntersection(args);
};

function TimedBlock({ task, tint, minutes: savedMinutes, column, columns }: { task: Task; tint: string; minutes: number; column: number; columns: number }) {
  // Read-only: the block opens the task but can't be moved, and has no resize handle.
  const readOnly = useReadOnly();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id, disabled: readOnly });
  // While resizing, the block follows the pointer; the estimate is saved on release.
  const [draft, setDraft] = useState<number | null>(null);
  const minutes = draft ?? savedMinutes;
  const start = at(task.startAt ?? task.dueAt!);
  const top = (start.getHours() + start.getMinutes() / 60) * HOUR;
  const save = (m: number) => updateTask(task.id, { estimateMinutes: Math.max(SNAP, Math.min(24 * 60, m)) });
  const onResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const toMinutes = (y: number) => Math.max(SNAP, Math.round((savedMinutes + ((y - startY) / HOUR) * 60) / SNAP) * SNAP);
    const onMove = (ev: PointerEvent) => setDraft(toMinutes(ev.clientY));
    const onUp = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      const next = toMinutes(ev.clientY);
      setDraft(null);
      if (next !== savedMinutes) save(next);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
  };
  return (
    <div
      className={cn("absolute z-10", isDragging && "opacity-30")}
      style={{ top, height: Math.max(20, (minutes / 60) * HOUR - 2), left: `calc(${(column / columns) * 100}% + 2px)`, width: `calc(${100 / columns}% - 4px)` }}
    >
    <button
      ref={setNodeRef}
      type="button"
      data-testid="calendar-block"
      data-draggable={!readOnly}
      className={cn("no-callout absolute inset-0 touch-manipulation overflow-hidden rounded-md px-1.5 py-0.5 text-left text-[11px] leading-tight select-none", readOnly ? "cursor-pointer" : "cursor-grab active:cursor-grabbing", task.status === "done" && "line-through opacity-50")}
      style={{ background: `color-mix(in oklab, ${tint} 22%, var(--surface))`, borderLeft: `2px solid ${tint}` }}
      onClick={(e) => {
        e.stopPropagation();
        useUI.getState().openTask(task.id);
      }}
      {...(readOnly ? {} : attributes)}
      {...(readOnly ? {} : listeners)}
    >
      {minutes >= 40 ? (
        <>
          <span className="block truncate font-medium">{task.title}</span>
          <span className="tabular text-muted">{format(start, "h:mm a")}</span>
        </>
      ) : (
        // Too short for two lines: time and title share one.
        <span className="flex items-baseline gap-1.5">
          <span className="truncate font-medium">{task.title}</span>
          <span className="tabular shrink-0 text-muted">{format(start, "h:mm a")}</span>
        </span>
      )}
    </button>
      {/* Drag the bottom edge to change the length; arrow keys do the same in 15-minute steps. */}
      {!readOnly && <div
        role="slider"
        tabIndex={0}
        aria-label={`Length of ${task.title}`}
        aria-valuemin={SNAP}
        aria-valuemax={24 * 60}
        aria-valuenow={minutes}
        aria-valuetext={formatMinutes(minutes)}
        data-testid="calendar-resize"
        onPointerDown={onResizeStart}
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            e.stopPropagation();
            save(savedMinutes + (e.key === "ArrowDown" ? SNAP : -SNAP));
          }
        }}
        className="absolute inset-x-1 bottom-0 h-2 cursor-ns-resize touch-none rounded-b-md hover:bg-ink/15 focus-visible:bg-accent/40"
      />}
    </div>
  );
}

/** Lays out overlapping blocks side by side. */
function layoutDay(tasks: Task[], minutes: (t: Task) => number) {
  const items = tasks
    .map((t) => {
      const start = Date.parse(t.startAt ?? t.dueAt!);
      return { t, start, end: start + minutes(t) * 60000, column: 0, columns: 1 };
    })
    .sort((a, b) => a.start - b.start);
  let cluster: typeof items = [];
  let clusterEnd = 0;
  const finish = () => {
    const ends: number[] = [];
    for (const it of cluster) {
      let c = ends.findIndex((e) => e <= it.start);
      if (c === -1) c = ends.length;
      ends[c] = it.end;
      it.column = c;
    }
    for (const it of cluster) it.columns = ends.length;
    cluster = [];
  };
  for (const it of items) {
    if (cluster.length && it.start >= clusterEnd) {
      finish();
      clusterEnd = 0;
    }
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.end);
  }
  finish();
  return items;
}

function AllDayCell({ day, children }: { day: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `day:${day}` });
  return <div ref={setNodeRef} data-testid={`allday-${day}`} className={cn("min-h-8 min-w-0 space-y-0.5 border-l border-line p-0.5", isOver && "bg-accent/15")}>{children}</div>;
}

function TimeGrid({ days, tasksByDay, deadlinesByDay, projects }: { days: string[]; tasksByDay: Map<string, Task[]>; deadlinesByDay: Map<string, Task[]>; projects: { id: string; color: string }[] }) {
  const settings = useData((d) => d.user.settings);
  const scroller = useRef<HTMLDivElement>(null);
  const [nowTop, setNowTop] = useState<number | null>(null);
  useEffect(() => {
    const [h] = settings.workStart.split(":").map(Number);
    scroller.current?.scrollTo({ top: Math.max(0, h - 1) * HOUR });
    const update = () => {
      const n = at(Date.now());
      setNowTop((n.getHours() + n.getMinutes() / 60) * HOUR);
    };
    update();
    const i = setInterval(update, 60000);
    return () => clearInterval(i);
  }, [settings.workStart]);
  const cols = { gridTemplateColumns: `3rem repeat(${days.length}, minmax(0, 1fr))` };
  const today = todayKey();
  return (
    <Card className="overflow-hidden">
      <div className="grid border-b border-line" style={cols}>
        <div />
        {days.map((d) => (
          <div key={d} className="border-l border-line py-1.5 text-center">
            <p className="text-[11px] text-faint">{format(fromKey(d), days.length > 1 ? "EEE" : "EEEE")}</p>
            <p className={cn("tabular mx-auto flex size-6 items-center justify-center rounded-full text-[13px]", d === today && "bg-accent font-semibold text-accent-fg")}>{Number(d.slice(8))}</p>
          </div>
        ))}
      </div>
      <div className="grid border-b border-line" style={cols}>
        <div className="py-1 pr-1 text-right text-[10px] text-faint">all day</div>
        {days.map((d) => (
          <AllDayCell key={d} day={d}>
            {(tasksByDay.get(d) ?? []).filter((t) => !t.timed).map((t) => <Chip key={t.id} task={t} tint={color(t, projects)} />)}
            {(deadlinesByDay.get(d) ?? []).map((t) => <DeadlineMarker key={`dl-${t.id}`} task={t} />)}
          </AllDayCell>
        ))}
      </div>
      <div ref={scroller} className="max-h-[62dvh] overflow-y-auto">
        <div className="grid" style={cols}>
          <div>
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="tabular pr-1 text-right text-[10px] text-faint" style={{ height: HOUR }}>{h === 0 ? "" : `${h % 12 || 12}${h < 12 ? "a" : "p"}`}</div>
            ))}
          </div>
          {days.map((d) => {
            const timed = (tasksByDay.get(d) ?? []).filter((t) => t.timed);
            const laid = layoutDay(timed, (t) => minutesOf(t, settings));
            return (
              <div key={d} className="relative border-l border-line">
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h}>
                    <HourSlot day={d} hour={h} half={false} />
                    <HourSlot day={d} hour={h} half />
                  </div>
                ))}
                {laid.map((it) => <TimedBlock key={it.t.id} task={it.t} tint={color(it.t, projects)} minutes={minutesOf(it.t, settings)} column={it.column} columns={it.columns} />)}
                {d === today && nowTop !== null && <div className="pointer-events-none absolute inset-x-0 z-20 h-px bg-danger" style={{ top: nowTop }}><span className="absolute -top-[3px] -left-[3px] size-[7px] rounded-full bg-danger" /></div>}
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
}

function Unscheduled({ tasks, projects }: { tasks: Task[]; projects: { id: string; color: string }[] }) {
  return (
    <Card>
      <div className="px-3 pt-3 pb-1.5">
        <h2 className="text-[13px] font-medium">Unscheduled</h2>
        <p className="text-xs text-faint"><Writable fallback="Not yet scheduled (read-only demo)">Drag onto the calendar</Writable></p>
      </div>
      {tasks.length ? (
        <div className="max-h-[60dvh] space-y-1 overflow-y-auto px-2 pb-2">
          {tasks.slice(0, 50).map((t) => (
            <div key={t.id} className="flex items-center gap-1">
              <Writable><GripVertical className="size-3 shrink-0 text-faint" /></Writable>
              <div className="min-w-0 flex-1"><Chip task={t} tint={color(t, projects)} /></div>
            </div>
          ))}
        </div>
      ) : (
        <Empty className="py-6" icon={<CalendarOff />} title="All scheduled" />
      )}
    </Card>
  );
}

export default function CalendarPage() {
  const tasks = useData((d) => d.tasks);
  const projects = useData((d) => d.projects);
  const settings = useData((d) => d.user.settings);
  const [view, setView] = useState<View>("month");
  const [anchor, setAnchor] = useState(todayKey());
  const [project, setProject] = useState(ANY);
  const [priority, setPriority] = useState(ANY);
  const [activeId, setActiveId] = useState<string | null>(null);
  const readOnly = useReadOnly();

  useEffect(() => {
    // Phones start on the view that fits them.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (window.innerWidth < 640) setView("day");
  }, []);

  // Mouse + Touch, not Pointer + Touch: a pointer sensor claims touches first and then cancels.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    // Space picks up; Enter stays free to open the task.
    useSensor(KeyboardSensor, { keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space"] } }),
  );

  const filtered = useMemo(
    () => tasks.filter((t) => !t.parentId && !t.archivedAt && (project === ANY || t.projectId === project) && (priority === ANY || t.priority === Number(priority))),
    [tasks, project, priority],
  );

  const tasksByDay = useMemo(() => {
    const map = new Map<string, Task[]>();
    const add = (k: string, t: Task) => map.set(k, [...(map.get(k) ?? []), t]);
    for (const t of filtered) {
      const a = anchorDay(t);
      if (a) add(a, t);
    }
    for (const list of map.values()) list.sort((a, b) => Number(b.timed) - Number(a.timed) || (a.startAt ?? a.dueAt ?? "").localeCompare(b.startAt ?? b.dueAt ?? ""));
    return map;
  }, [filtered]);

  const deadlinesByDay = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of filtered) {
      const due = dueDay(t);
      if (due && t.startAt && t.status !== "done" && due !== anchorDay(t)) map.set(due, [...(map.get(due) ?? []), t]);
    }
    return map;
  }, [filtered]);

  const unscheduled = useMemo(() => filtered.filter((t) => !t.dueAt && !t.startAt && t.status !== "done").sort((a, b) => b.priority - a.priority), [filtered]);
  const deadlines = useMemo(() => {
    const first = view === "month" ? `${anchor.slice(0, 7)}-01` : anchor;
    return filtered.filter((t) => t.startAt && t.dueAt && t.status !== "done" && dueDay(t)! >= first).sort((a, b) => a.dueAt!.localeCompare(b.dueAt!)).slice(0, 6);
  }, [filtered, anchor, view]);

  const move = (dir: number) => {
    if (view === "day") setAnchor(addDaysKey(anchor, dir));
    else if (view === "week") setAnchor(addDaysKey(anchor, 7 * dir));
    else {
      const [y, m] = anchor.split("-").map(Number);
      setAnchor(new Date(Date.UTC(y, m - 1 + dir, 1)).toISOString().slice(0, 10));
    }
  };

  // Keyboard: arrows move, T is today, M / W / D switch views.
  const moveRef = useRef(move);
  useEffect(() => {
    moveRef.current = move;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return;
      if (document.querySelector('[role="dialog"]')) return;
      // Arrow keys on a focused calendar item belong to drag-and-drop.
      if (el.closest('[aria-roledescription="draggable"]')) return;
      const k = e.key.toLowerCase();
      if (e.key === "ArrowLeft") moveRef.current(-1);
      else if (e.key === "ArrowRight") moveRef.current(1);
      else if (k === "t") setAnchor(todayKey());
      else if (k === "m") setView("month");
      else if (k === "w") setView("week");
      else if (k === "d") setView("day");
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onEnd = ({ active, over }: DragEndEvent) => {
    setActiveId(null);
    if (!over) return;
    const task = tasks.find((t) => t.id === active.id);
    if (!task) return;
    const id = String(over.id);
    if (id.startsWith("day:")) {
      const day = id.slice(4);
      // Month view moves the day but keeps the time; the all-day row clears it.
      const iso = task.startAt ?? task.dueAt;
      if (view === "month" && task.timed && iso) {
        const clock = at(iso);
        updateTask(task.id, rescheduleTask(task, { startIso: isoAt(day, clock.getHours(), clock.getMinutes()), timed: true }, allDayIso));
        return;
      }
      updateTask(task.id, rescheduleTask(task, { allDayKey: day, timed: false }, allDayIso));
    } else if (id.startsWith("slot:")) {
      const [, day, hour, minute] = id.split(":");
      updateTask(task.id, rescheduleTask(task, { startIso: isoAt(day, Number(hour), Number(minute)), timed: true }, allDayIso));
    }
  };

  const weekFirst = weekStartKey(anchor, settings.weekStart);
  const title =
    view === "month"
      ? format(fromKey(anchor), "MMMM yyyy")
      : view === "day"
        ? format(fromKey(anchor), "EEEE, MMM d")
        : `${format(fromKey(weekFirst), "MMM d")} - ${format(fromKey(addDaysKey(weekFirst, 6)), "MMM d")}`;
  const active = activeId ? tasks.find((t) => t.id === activeId) : null;

  return (
    <>
      <PageHeader title="Calendar" actions={<Writable><Button variant="primary" className="sm:hidden" onClick={() => useUI.getState().openQuickAdd({ dueDay: anchor })}><Plus /> New</Button></Writable>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" aria-label="Previous" onClick={() => move(-1)}><ChevronLeft /></Button>
          <Button size="icon" variant="ghost" aria-label="Next" onClick={() => move(1)}><ChevronRight /></Button>
          <Button size="sm" onClick={() => setAnchor(todayKey())}>Today</Button>
        </div>
        <h2 data-testid="calendar-title" className="min-w-36 text-sm font-medium">{title}</h2>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select ariaLabel="Filter by project" className="w-32 sm:w-40" value={project} onValueChange={setProject} options={[{ value: ANY, label: "All projects" }, ...projects.map((p) => ({ value: p.id, label: p.name, color: p.color }))]} />
          <Select ariaLabel="Filter by priority" className="w-32" value={priority} onValueChange={setPriority} options={[{ value: ANY, label: "Any priority" }, ...PRIORITIES.map((p) => ({ value: String(p.id), label: p.label, color: p.color }))]} />
          <Segmented value={view} onChange={setView} options={[{ value: "month", label: "Month" }, { value: "week", label: "Week" }, { value: "day", label: "Day" }]} />
        </div>
      </div>
      {/* Gentle edge scrolling: the default races past the intended time slot. */}
      <DndContext sensors={readOnly ? NO_SENSORS : sensors} collisionDetection={dropUnderPointer} autoScroll={{ acceleration: 2, threshold: { x: 0.1, y: 0.1 } }} onDragStart={({ active: a }: DragStartEvent) => setActiveId(String(a.id))} onDragEnd={onEnd} onDragCancel={() => setActiveId(null)}>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_14rem]">
          <div className="min-w-0">
            {view === "month" ? (
              <MonthView anchor={anchor} tasksByDay={tasksByDay} deadlinesByDay={deadlinesByDay} weekStart={settings.weekStart} projects={projects} onOpenDay={(d) => { setAnchor(d); setView("day"); }} />
            ) : (
              <TimeGrid days={view === "day" ? [anchor] : Array.from({ length: 7 }, (_, i) => addDaysKey(weekFirst, i))} tasksByDay={tasksByDay} deadlinesByDay={deadlinesByDay} projects={projects} />
            )}
          </div>
          <div className="space-y-3">
            <Unscheduled tasks={unscheduled} projects={projects} />
            {deadlines.length > 0 && (
              <Card>
                <h2 className="px-3 pt-3 pb-1.5 text-[13px] font-medium">Deadlines</h2>
                <ul className="space-y-1 px-3 pb-3 text-xs">
                  {deadlines.map((t) => (
                    <li key={t.id} className="flex justify-between gap-2">
                      <button type="button" className="truncate text-left text-muted hover:text-ink" onClick={() => useUI.getState().openTask(t.id)}>{t.title}</button>
                      <span className={cn("tabular shrink-0", isOverdue(t) ? "text-danger" : "text-faint")}>{format(fromKey(dueDay(t)!), "MMM d")}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        </div>
        <DragOverlay dropAnimation={null}>
          {active ? <div className="w-40 opacity-90"><Chip task={active} tint={color(active, projects)} overlay /></div> : null}
        </DragOverlay>
      </DndContext>
    </>
  );
}
