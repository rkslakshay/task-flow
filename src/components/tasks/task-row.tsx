"use client";

import { Archive, ArchiveRestore, CalendarClock, CheckSquare, Clock, Copy, GitBranch, GripVertical, ListChecks, MoreHorizontal, Repeat, Timer, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { memo, useState, type HTMLAttributes } from "react";
import { Badge, Button, Checkbox, cn, Confirm, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui";
import { archiveTasks, deleteTasks, duplicateTask, restoreTasks, toggleDone } from "@/lib/client/actions";
import { useFocus } from "@/lib/client/focus-store";
import { useData, useReadOnly } from "@/lib/client/store";
import { useUI } from "@/lib/client/ui-store";
import { formatDue, formatMinutes, isOverdue } from "@/lib/dates";
import { subtaskProgress } from "@/lib/task-utils";
import { priorityMeta, type Task } from "@/lib/types";

/** The round check that doubles as the priority indicator, as a ring in the priority's colour. */
export function TaskCheck({ task, className }: { task: Task; className?: string }) {
  const color = priorityMeta(task.priority).color;
  const done = task.status === "done";
  // In a read-only demo account the ring still shows status and priority, but can't be ticked.
  const readOnly = useReadOnly();
  return (
    <button
      type="button"
      role="checkbox"
      disabled={readOnly}
      aria-checked={done}
      aria-label={`${done ? "Reopen" : "Complete"} ${task.title}`}
      onClick={(e) => {
        e.stopPropagation();
        toggleDone(task);
      }}
      // The visible ring stays small; ::before widens the target for fingers.
      className={cn("group/check relative flex size-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-all before:absolute before:-inset-2 before:content-['']", readOnly ? "cursor-default" : "hover:scale-110", className)}
      style={{ borderColor: done ? "var(--success-strong)" : color, background: done ? "var(--success-strong)" : `${color}14` }}
    >
      <svg viewBox="0 0 12 12" className={cn("size-2.5 transition-opacity", done ? "opacity-100" : readOnly ? "opacity-0" : "opacity-0 group-hover/check:opacity-60")} fill="none" stroke={done ? "var(--success-fg)" : color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m2.5 6.5 2.4 2.4 4.6-5.3" />
      </svg>
    </button>
  );
}

export function TaskMeta({ task, hideProject }: { task: Task; hideProject?: boolean }) {
  const project = useData((d) => (task.projectId ? d.projects.find((p) => p.id === task.projectId) : undefined));
  const allLabels = useData((d) => d.labels);
  const subCount = useData((d) => subtaskProgress(d.tasks, task.id));
  const overdue = isOverdue(task);
  const checkDone = task.checklist.filter((c) => c.done).length;
  const labels = task.labelIds.map((id) => allLabels.find((l) => l.id === id)).filter((l) => !!l);
  const hasAny = task.dueAt || project || labels.length || subCount || task.checklist.length || task.estimateMinutes || task.recurrence;
  if (!hasAny) return null;
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-faint [&_svg]:size-3">
      {task.dueAt && (
        <span className={cn("flex items-center gap-1", overdue && "font-medium text-danger")}>
          <CalendarClock /> {formatDue(task)}
        </span>
      )}
      {task.recurrence && <Repeat aria-label="Repeats" />}
      {task.estimateMinutes ? <span className="flex items-center gap-1"><Clock /> {formatMinutes(task.estimateMinutes)}</span> : null}
      {subCount && <span className="flex items-center gap-1"><GitBranch /> {subCount}</span>}
      {task.checklist.length > 0 && <span className="flex items-center gap-1"><ListChecks /> {checkDone}/{task.checklist.length}</span>}
      {!hideProject && project && (
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-sm" style={{ background: project.color }} />
          {project.name}
        </span>
      )}
      {labels.map((l) => (
        <Badge key={l.id} color={l.color}>{l.name}</Badge>
      ))}
    </div>
  );
}

export function TaskMenu({ task }: { task: Task }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  // A read-only demo account keeps Open and Focus, and is offered nothing that changes data.
  const readOnly = useReadOnly();
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="iconSm" aria-label={`Actions for ${task.title}`} onClick={(e) => e.stopPropagation()}>
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent onClick={(e) => e.stopPropagation()}>
          <MenuItem onSelect={() => useUI.getState().openTask(task.id)}><CheckSquare /> Open</MenuItem>
          {!readOnly && <MenuItem onSelect={() => duplicateTask(task)}><Copy /> Duplicate</MenuItem>}
          <MenuItem
            onSelect={() => {
              useFocus.getState().setTask(task.id);
              router.push("/focus");
            }}
          >
            <Timer /> Focus on this
          </MenuItem>
          {!readOnly && (task.archivedAt ? (
            <MenuItem onSelect={() => restoreTasks([task.id])}><ArchiveRestore /> Restore</MenuItem>
          ) : (
            <MenuItem onSelect={() => archiveTasks([task.id])}><Archive /> Archive</MenuItem>
          ))}
          {!readOnly && <MenuSeparator />}
          {!readOnly && <MenuItem danger onSelect={() => setConfirm(true)}><Trash2 /> Delete</MenuItem>}
        </MenuContent>
      </Menu>
      <Confirm open={confirm && !readOnly} onOpenChange={setConfirm} title="Delete this task?" body={`"${task.title}" and its subtasks will be permanently deleted. Archive it instead if you may need it later.`} onConfirm={() => deleteTasks([task.id])} />
    </>
  );
}

type RowProps = {
  task: Task;
  hideProject?: boolean;
  selected?: boolean;
  selectable?: boolean;
  onSelect?: (v: boolean) => void;
  dragHandle?: HTMLAttributes<HTMLButtonElement>;
  compact?: boolean;
  /** Highlighted by keyboard navigation (J/K). */
  active?: boolean;
};

export const TaskRow = memo(function TaskRow({ task, hideProject, selected, selectable, onSelect, dragHandle, compact, active }: RowProps) {
  const done = task.status === "done";
  return (
    <div
      data-testid="task-row"
      data-active={active || undefined}
      onClick={() => useUI.getState().openTask(task.id)}
      className={cn("group relative flex cursor-pointer items-start gap-2.5 px-3 transition-colors hover:bg-surface-2/70", compact ? "py-1.5" : "py-2.5", selected && "bg-accent/8", active && "bg-surface-2 shadow-[inset_2px_0_0_var(--accent)]")}
    >
      {dragHandle && (
        <button type="button" aria-label={`Reorder ${task.title}`} onClick={(e) => e.stopPropagation()} className="-ml-1.5 mt-0.5 cursor-grab touch-none text-faint transition-opacity group-hover:opacity-100 focus:opacity-100 active:cursor-grabbing lg:opacity-0" {...dragHandle}>
          <GripVertical className="size-3.5" />
        </button>
      )}
      {selectable && <Checkbox className="mt-px" checked={!!selected} onCheckedChange={(v) => onSelect?.(v)} label={`Select ${task.title}`} />}
      <TaskCheck task={task} className="mt-px" />
      <div className="min-w-0 flex-1">
        {/* A real button, so the task can be opened from the keyboard; the row is the mouse shortcut. */}
        <button type="button" className={cn("block w-full truncate text-left text-[13px] leading-[18px]", done && "text-faint line-through")} onClick={(e) => { e.stopPropagation(); useUI.getState().openTask(task.id); }}>
          {task.title}
        </button>
        <TaskMeta task={task} hideProject={hideProject} />
      </div>
      {/* React events bubble through portals: without this, clicks in the menu's dialogs would open the task. */}
      <div onClick={(e) => e.stopPropagation()} className="opacity-100 transition-opacity focus-within:opacity-100 lg:opacity-0 lg:group-hover:opacity-100">
        <TaskMenu task={task} />
      </div>
    </div>
  );
});
