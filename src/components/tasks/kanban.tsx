"use client";

import { Writable } from "@/components/writable";
import { closestCorners, DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, useDroppable, useSensor, useSensors, type DragEndEvent, type DragOverEvent, type DragStartEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, cn, Input, Select } from "@/components/ui";
import { setStatus, updateTask } from "@/lib/client/actions";
import { useData, useReadOnly } from "@/lib/client/store";
import { useUI } from "@/lib/client/ui-store";
import { EMPTY_FILTERS, filterTasks, positionBetween, sortTasks } from "@/lib/task-utils";
import { PRIORITIES, STATUSES, type Status, type Task } from "@/lib/types";
import { TaskCheck, TaskMeta } from "./task-row";

const ANY = "__any";
const COLUMN_LIMIT = 50;

function CardBody({ task, hideProject }: { task: Task; hideProject?: boolean }) {
  return (
    <div className="flex items-start gap-2">
      <TaskCheck task={task} className="mt-px" />
      <div className="min-w-0 flex-1">
        <button type="button" className={cn("block w-full cursor-inherit text-left text-[13px] leading-[18px] break-words", task.status === "done" && "text-faint line-through")} onClick={(e) => { e.stopPropagation(); useUI.getState().openTask(task.id); }}>
          {task.title}
        </button>
        <TaskMeta task={task} hideProject={hideProject} />
      </div>
    </div>
  );
}

/** A read-only demo account: no mouse, touch or keyboard drag can start. */
const NO_SENSORS: ReturnType<typeof useSensors> = [];

function KanbanCard({ task, hideProject }: { task: Task; hideProject?: boolean }) {
  // A read-only demo account can open cards but never pick them up: no drag listeners, no grab cursor.
  const readOnly = useReadOnly();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id, data: { type: "task", status: task.status }, disabled: readOnly });
  return (
    <div
      ref={setNodeRef}
      data-testid="kanban-card"
      data-draggable={!readOnly}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("no-callout touch-manipulation rounded-lg border border-line bg-surface-2 p-2.5 transition-colors select-none hover:border-line-strong", readOnly ? "cursor-pointer" : "cursor-grab active:cursor-grabbing", isDragging && "opacity-30")}
      onClick={() => useUI.getState().openTask(task.id)}
      {...(readOnly ? {} : attributes)}
      {...(readOnly ? {} : listeners)}
      role="group"
      aria-roledescription={readOnly ? "Card" : "Draggable card. Press Space to pick up."}
    >
      <CardBody task={task} hideProject={hideProject} />
    </div>
  );
}

function Column({ status, tasks, total, projectId, hideProject, onShowAll }: { status: (typeof STATUSES)[number]; tasks: Task[]; total: number; projectId?: string; hideProject?: boolean; onShowAll: () => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${status.id}`, data: { type: "column", status: status.id } });
  return (
    <section aria-label={status.label} data-testid={`column-${status.id}`} className="flex w-[78vw] shrink-0 snap-start flex-col rounded-xl border border-line bg-surface/60 sm:w-72 lg:w-auto lg:min-w-0 lg:flex-1">
      <header className="flex items-center gap-2 px-3 pt-2.5 pb-2">
        <span className="size-2 rounded-full" style={{ background: status.color }} />
        <h2 className="text-[13px] font-medium">{status.label}</h2>
        <span className="tabular text-xs text-faint">{total}</span>
        <Writable><Button size="iconSm" variant="ghost" className="ml-auto" aria-label={`Add task to ${status.label}`} onClick={() => useUI.getState().openQuickAdd({ status: status.id, projectId: projectId ?? null })}><Plus /></Button></Writable>
      </header>
      <div ref={setNodeRef} className={cn("min-h-32 flex-1 space-y-1.5 rounded-b-xl px-2 pb-2 transition-colors", isOver && "bg-accent/5")}>
        <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          {tasks.map((t) => <KanbanCard key={t.id} task={t} hideProject={hideProject} />)}
        </SortableContext>
        {!tasks.length && <p className="py-6 text-center text-xs text-faint">Drop tasks here</p>}
        {total > tasks.length && <Button size="sm" variant="ghost" className="w-full" onClick={onShowAll}>Show all {total}</Button>}
      </div>
    </section>
  );
}

export function Kanban({ projectId }: { projectId?: string }) {
  const tasks = useData((d) => d.tasks);
  const projects = useData((d) => d.projects);
  const readOnly = useReadOnly();
  const [query, setQuery] = useState("");
  const [priority, setPriority] = useState(ANY);
  const [project, setProject] = useState(projectId ?? ANY);
  const [activeId, setActiveId] = useState<string | null>(null);
  /** While dragging, the card's column is held locally so it can move between columns live. */
  const [dragStatus, setDragStatus] = useState<Status | null>(null);

  const [expanded, setExpanded] = useState<Set<Status>>(new Set());

  // Mouse + Touch, not Pointer + Touch: a pointer sensor claims touches first and then cancels.
  // A held press picks a card up; a quick swipe still scrolls the board.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    // Space picks up; Enter stays free to open the task from the card's title.
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space"] } }),
  );

  const filtered = useMemo(() => {
    const list = filterTasks(tasks, {
      ...EMPTY_FILTERS,
      view: "all",
      query,
      priorities: priority === ANY ? [] : [Number(priority)],
      projectId: project === ANY ? null : project,
    }).filter((t) => !t.archivedAt);
    return sortTasks(list, "manual");
  }, [tasks, query, priority, project]);

  const columns = useMemo(() => {
    const map: Record<Status, Task[]> = { todo: [], in_progress: [], in_review: [], done: [] };
    for (const t of filtered) {
      const s = t.id === activeId && dragStatus ? dragStatus : t.status;
      map[s].push(t);
    }
    return map;
  }, [filtered, activeId, dragStatus]);

  const statusOfOver = (over: DragOverEvent["over"]): Status | null => {
    if (!over) return null;
    const data = over.data.current as { type: string; status: Status } | undefined;
    if (data?.type === "column") return data.status;
    if (String(over.id).startsWith("col:")) return String(over.id).slice(4) as Status;
    const overTask = tasks.find((t) => t.id === over.id);
    return overTask ? (overTask.id === activeId && dragStatus ? dragStatus : overTask.status) : null;
  };

  const onStart = ({ active }: DragStartEvent) => {
    setActiveId(String(active.id));
    setDragStatus(tasks.find((t) => t.id === active.id)?.status ?? null);
  };
  const onOver = ({ over }: DragOverEvent) => {
    const s = statusOfOver(over);
    if (s && s !== dragStatus) setDragStatus(s);
  };
  const onEnd = ({ active, over }: DragEndEvent) => {
    const task = tasks.find((t) => t.id === active.id);
    const target = statusOfOver(over) ?? dragStatus;
    setActiveId(null);
    setDragStatus(null);
    if (!task || !target || !over) return;
    const list = columns[target];
    const siblings = list.filter((t) => t.id !== task.id);
    // Index in the full column: removing the card first means this lands it *after* the
    // card it was dropped on when moving down, and before it when moving up.
    const overIndex = list.findIndex((t) => t.id === over.id);
    const index = overIndex === -1 ? siblings.length : overIndex;
    const position = positionBetween(siblings[index - 1]?.position, siblings[index]?.position);
    if (target !== task.status) setStatus(task, target, { position });
    else if (over.id !== task.id) updateTask(task.id, { position });
  };

  const active = activeId ? tasks.find((t) => t.id === activeId) : null;

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-40 flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-faint" />
          <Input aria-label="Search board" placeholder="Filter cards" className="pl-8" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Select ariaLabel="Filter by priority" className="w-36" value={priority} onValueChange={setPriority} options={[{ value: ANY, label: "Any priority" }, ...PRIORITIES.map((p) => ({ value: String(p.id), label: p.label, color: p.color }))]} />
        {!projectId && <Select ariaLabel="Filter by project" className="w-40" value={project} onValueChange={setProject} options={[{ value: ANY, label: "All projects" }, ...projects.map((p) => ({ value: p.id, label: p.name, color: p.color }))]} />}
      </div>
      {/* Gentle edge scrolling: the default races past the next column on a phone-width board. */}
      <DndContext sensors={readOnly ? NO_SENSORS : sensors} collisionDetection={closestCorners} autoScroll={{ acceleration: 2, threshold: { x: 0.12, y: 0.15 } }} onDragStart={onStart} onDragOver={onOver} onDragEnd={onEnd} onDragCancel={() => { setActiveId(null); setDragStatus(null); }}>
        <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
          {STATUSES.map((s) => (
            <Column
              key={s.id}
              status={s}
              total={columns[s.id].length}
              tasks={expanded.has(s.id) ? columns[s.id] : columns[s.id].slice(0, COLUMN_LIMIT)}
              projectId={projectId}
              hideProject={!!projectId}
              onShowAll={() => setExpanded((prev) => new Set(prev).add(s.id))}
            />
          ))}
        </div>
        {/* No drop animation: a drag started while it played would be silently ignored. */}
        <DragOverlay dropAnimation={null}>
          {active ? <div className="rotate-1 rounded-lg border border-line-strong bg-surface-3 p-2.5 shadow-float"><CardBody task={active} hideProject={!!projectId} /></div> : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}
