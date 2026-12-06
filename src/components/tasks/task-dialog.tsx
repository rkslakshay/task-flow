"use client";

import { Writable } from "@/components/writable";
import { Archive, ArchiveRestore, Check, ChevronRight, Copy, Lightbulb, Plus, Tag, Timer, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Badge, Button, Checkbox, cn, Confirm, Dialog, Field, Input, Popover, PopoverContent, PopoverTrigger, Select, Textarea } from "@/components/ui";
import { addSubtask, archiveTasks, deleteTasks, duplicateTask, ensureLabelCommand, newId, restoreTasks, setStatus, updateTask } from "@/lib/client/actions";
import { useFocus } from "@/lib/client/focus-store";
import { dispatch, useData, useReadOnly } from "@/lib/client/store";
import { takeTaskReturnFocus, useUI } from "@/lib/client/ui-store";
import { suggestPriority } from "@/lib/assistant";
import { allDayIso, combine, inputDate, inputTime, todayKey } from "@/lib/dates";
import { describeRecurrence } from "@/lib/recurrence";
import { subtasksOf } from "@/lib/task-utils";
import { PALETTE, PRIORITIES, priorityMeta, STATUSES, type Recurrence, type Status, type Task } from "@/lib/types";
import { TaskCheck } from "./task-row";

const NONE = "__none";

/** A text input that holds its draft locally and saves on blur. */
function useDraft(value: string, commit: (v: string) => void, { required = false } = {}) {
  const [draft, setDraft] = useState(value);
  const [synced, setSynced] = useState(value);
  if (value !== synced) {
    // The saved value changed elsewhere (another tab, a sync): show it.
    setSynced(value);
    setDraft(value);
  }
  // Closing with Escape unmounts without a blur event, so unsaved text is committed on the way out.
  const latest = useRef({ draft, value, commit });
  useEffect(() => {
    latest.current = { draft, value, commit };
  });
  useEffect(
    () => () => {
      const l = latest.current;
      if (l.draft !== l.value) l.commit(l.draft);
    },
    [],
  );
  return {
    value: draft,
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    onBlur: () => {
      if (required && !draft.trim()) setDraft(value);
      else if (draft !== value) commit(draft);
    },
  };
}

function NumberField({ label, value, onCommit, hint }: { label: string; value: number | null; onCommit: (v: number | null) => void; hint?: string }) {
  const d = useDraft(value === null ? "" : String(value), (v) => onCommit(v === "" ? null : Math.max(0, Math.round(Number(v)) || 0)));
  return (
    <Field label={label} hint={hint}>
      <Input type="number" min={0} inputMode="numeric" placeholder="None" {...d} />
    </Field>
  );
}

function DateTimeField({ label, iso, timed, onChange, className }: { label: string; iso: string | null; timed: boolean; onChange: (date: string, time: string) => void; className?: string }) {
  const date = inputDate(iso, timed);
  const time = inputTime(iso, timed);
  return (
    <Field group label={label} className={className}>
      <div className="flex gap-1.5">
        <Input aria-label={`${label} date`} type="date" value={date} onChange={(e) => onChange(e.target.value, time)} className="min-w-0 flex-[3]" />
        <Input aria-label={`${label} time`} type="time" value={time} disabled={!date} onChange={(e) => onChange(date, e.target.value)} className="min-w-0 flex-[2]" />
      </div>
    </Field>
  );
}

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

function RecurrenceField({ task }: { task: Task }) {
  const r = task.recurrence;
  const set = (next: Recurrence | null) => {
    // A repeating task needs a date to repeat from.
    const patch: Partial<Task> = { recurrence: next };
    if (next && !task.dueAt && !task.startAt) patch.dueAt = allDayIso(todayKey());
    updateTask(task.id, patch);
  };
  return (
    <div>
      <Field group label="Repeat" hint={r ? describeRecurrence(r) : undefined}>
        <div className="flex gap-1.5">
          <Select
            ariaLabel="Repeat frequency"
            className="min-w-0 flex-1"
            value={r?.freq ?? NONE}
            onValueChange={(v) => set(v === NONE ? null : { freq: v as Recurrence["freq"], interval: r?.interval ?? 1 })}
            options={[
              { value: NONE, label: "Does not repeat" },
              { value: "daily", label: "Daily" },
              { value: "weekly", label: "Weekly" },
              { value: "monthly", label: "Monthly" },
              { value: "yearly", label: "Yearly" },
            ]}
          />
          {r && (
            <Input
              aria-label="Repeat interval"
              type="number"
              min={1}
              max={365}
              className="w-16"
              value={r.interval}
              onChange={(e) => set({ ...r, interval: Math.min(365, Math.max(1, Number(e.target.value) || 1)) })}
            />
          )}
        </div>
      </Field>
      {r?.freq === "weekly" && (
        <div className="mt-1.5 flex gap-1">
          {WEEKDAYS.map((d, i) => {
            const on = r.weekdays?.includes(i);
            return (
              <button
                key={i}
                type="button"
                aria-pressed={!!on}
                aria-label={["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][i]}
                onClick={() => set({ ...r, weekdays: on ? r.weekdays!.filter((x) => x !== i) : [...(r.weekdays ?? []), i] })}
                className={cn("size-7 rounded-md border text-xs", on ? "border-accent bg-accent/15 text-accent" : "border-line text-muted hover:bg-surface-2")}
              >
                {d}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Category picker that can also create one on the spot. */
function CategoryField({ task, categories }: { task: Task; categories: { id: string; name: string; color: string }[] }) {
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const create = () => {
    const clean = name.trim();
    if (!clean) return;
    const existing = categories.find((c) => c.name.toLowerCase() === clean.toLowerCase());
    const id = existing?.id ?? newId();
    if (!existing) dispatch({ type: "category.create", data: { id, name: clean, color: PALETTE[categories.length % PALETTE.length] } });
    updateTask(task.id, { categoryId: id });
    setName("");
    setOpen(false);
  };
  return (
    <Field group label="Category">
      <div className="flex gap-1.5">
        <Select
          ariaLabel="Category"
          className="min-w-0 flex-1"
          value={task.categoryId ?? NONE}
          onValueChange={(v) => updateTask(task.id, { categoryId: v === NONE ? null : v })}
          options={[{ value: NONE, label: "No category" }, ...categories.map((c) => ({ value: c.id, label: c.name, color: c.color }))]}
        />
        <Writable><Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button size="icon" aria-label="New category"><Plus /></Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-56">
            <form onSubmit={(e) => { e.preventDefault(); create(); }} className="flex gap-1">
              <Input aria-label="New category name" placeholder="New category" className="h-8" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
              <Button type="submit" size="icon" aria-label="Create category" disabled={!name.trim()}><Check /></Button>
            </form>
          </PopoverContent>
        </Popover></Writable>
      </div>
    </Field>
  );
}

function LabelsField({ task }: { task: Task }) {
  const labels = useData((d) => d.labels);
  const [name, setName] = useState("");
  const toggle = (id: string) => updateTask(task.id, { labelIds: task.labelIds.includes(id) ? task.labelIds.filter((x) => x !== id) : [...task.labelIds, id] });
  const addNew = () => {
    const clean = name.trim();
    if (!clean) return;
    const { id, command } = ensureLabelCommand(clean);
    if (command) dispatch(command);
    if (!task.labelIds.includes(id)) updateTask(task.id, { labelIds: [...task.labelIds, id] });
    setName("");
  };
  return (
    <Field group label="Labels">
      <div className="flex min-h-9 flex-wrap items-center gap-1">
        {task.labelIds.map((id) => {
          const l = labels.find((x) => x.id === id);
          return l ? <Badge key={id} color={l.color}>{l.name}</Badge> : null;
        })}
        {/* Read-only accounts see the labels themselves, or "No labels", never an edit control. */}
        <Writable fallback={task.labelIds.length ? null : <span className="text-[13px] text-faint">No labels</span>}><Popover>
          <PopoverTrigger asChild>
            <Button size="sm" variant="ghost"><Tag /> {task.labelIds.length ? "Edit" : "Add label"}</Button>
          </PopoverTrigger>
          <PopoverContent className="w-56">
            <div className="mb-2 flex gap-1">
              <Input value={name} placeholder="New label" className="h-8" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addNew(); } }} />
              <Button size="icon" aria-label="Add label" onClick={addNew}><Plus /></Button>
            </div>
            <div className="max-h-48 space-y-px overflow-y-auto">
              {labels.map((l) => (
                <button key={l.id} type="button" onClick={() => toggle(l.id)} className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] hover:bg-surface-3">
                  <span className="size-2 rounded-full" style={{ background: l.color }} />
                  <span className="flex-1 truncate">{l.name}</span>
                  {task.labelIds.includes(l.id) && <Check className="size-3.5 text-accent" />}
                </button>
              ))}
              {!labels.length && <p className="px-2 py-1 text-xs text-faint">No labels yet</p>}
            </div>
          </PopoverContent>
        </Popover></Writable>
      </div>
    </Field>
  );
}

function AddLine({ placeholder, onAdd, label }: { placeholder: string; onAdd: (v: string) => void; label: string }) {
  const [v, setV] = useState("");
  const submit = () => {
    if (v.trim()) onAdd(v.trim());
    setV("");
  };
  return (
    <div className="mt-1 flex items-center gap-1.5">
      <Plus className="ml-0.5 size-3.5 shrink-0 text-faint" />
      <input
        aria-label={label}
        value={v}
        placeholder={placeholder}
        onChange={(e) => setV(e.target.value)}
        onBlur={submit}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }}
        className="h-7 min-w-0 flex-1 bg-transparent text-[13px] placeholder:text-faint focus:outline-none"
      />
    </div>
  );
}

function TaskEditor({ task, close }: { task: Task; close: () => void }) {
  const router = useRouter();
  const allTasks = useData((d) => d.tasks);
  const projects = useData((d) => d.projects);
  const categories = useData((d) => d.categories);
  const subtasks = subtasksOf(allTasks, task.id);
  const [confirm, setConfirm] = useState(false);
  // A shared demo account: every detail stays readable, nothing can be changed, and no action
  // that would change data is offered. Viewing controls (More options, subtasks) still work.
  const readOnly = useReadOnly();
  // Read-only fields read as plain values rather than as greyed-out inputs: no border, fill or
  // dropdown chevron, full-contrast text. Only ever applied to a read-only account.
  const viewOnly = readOnly ? "[&_:is(button,input):disabled]:cursor-default [&_:is(button,input):disabled]:border-transparent [&_:is(button,input):disabled]:bg-transparent [&_:is(button,input):disabled]:shadow-none [&_[role=combobox]:disabled>span[aria-hidden]]:hidden" : "";
  const title = useDraft(task.title, (v) => { if (v.trim()) updateTask(task.id, { title: v.trim() }); }, { required: true });
  const description = useDraft(task.description, (v) => updateTask(task.id, { description: v }));
  const suggestion = task.status !== "done" ? suggestPriority(task, todayKey()) : null;
  const showSuggestion = !readOnly && suggestion && suggestion.priority > task.priority;

  // "More options" opens by itself when any field inside it is in use, and otherwise
  // remembers how the user last left it.
  const category = categories.find((c) => c.id === task.categoryId);
  const moreSummary = [
    category?.name,
    task.startAt && "start date",
    task.estimateMinutes && `${task.estimateMinutes}m estimate`,
    task.actualMinutes && `${task.actualMinutes}m spent`,
    task.reminderMinutes !== null && "reminder",
    task.recurrence && describeRecurrence(task.recurrence).toLowerCase(),
  ].filter(Boolean).join(", ");
  const [moreOpen, setMoreOpen] = useState(() => {
    try {
      return !!moreSummary || localStorage.getItem("taskflow:dialog-more") === "1";
    } catch {
      return !!moreSummary;
    }
  });
  const toggleMore = (v: boolean) => {
    setMoreOpen(v);
    try {
      localStorage.setItem("taskflow:dialog-more", v ? "1" : "0");
    } catch {}
  };

  // Dates: "timed" is shared, so adding a time to one field promotes the other to a default time.
  const setDates = (field: "startAt" | "dueAt", date: string, time: string) => {
    const other = field === "dueAt" ? "startAt" : "dueAt";
    const otherIso = task[other];
    const timed = !!time;
    const patch: Partial<Task> = { [field]: combine(date, time), timed };
    if (otherIso) {
      const otherDate = inputDate(otherIso, task.timed);
      const otherTime = inputTime(otherIso, task.timed) || (timed ? (other === "dueAt" ? "17:00" : "09:00") : "");
      patch[other] = combine(otherDate, timed ? otherTime : "");
    }
    updateTask(task.id, patch);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2.5">
        <fieldset disabled={readOnly} className="contents"><TaskCheck task={task} className="mt-2.5" /></fieldset>
        <Textarea readOnly={readOnly} aria-label="Task title" rows={1} maxLength={500} className="min-h-0 resize-none border-transparent bg-transparent px-1.5 text-base font-medium [field-sizing:content] hover:border-line" {...title} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} />
      </div>
      {task.parentId && (
        <Button size="sm" variant="ghost" onClick={() => useUI.getState().openTask(task.parentId)}>Back to parent task</Button>
      )}
      <Textarea readOnly={readOnly} aria-label="Description" placeholder={readOnly ? "No description" : "Add details, links or notes"} className={readOnly ? "cursor-default resize-none border-transparent bg-transparent" : undefined} {...description} />

      <fieldset disabled={readOnly} className={cn("grid min-w-0 grid-cols-2 gap-3", viewOnly)}>
        <Field label="Status">
          <Select
            ariaLabel="Status"
            value={task.status}
            onValueChange={(v) => setStatus(task, v as Status)}
            options={STATUSES.map((s) => ({ value: s.id, label: s.label, color: s.color }))}
          />
        </Field>
        <Field label="Priority">
          <Select
            ariaLabel="Priority"
            value={String(task.priority)}
            onValueChange={(v) => updateTask(task.id, { priority: Number(v) })}
            options={PRIORITIES.map((p) => ({ value: String(p.id), label: p.label, color: p.color }))}
          />
        </Field>
        <Field label="Project">
          <Select
            ariaLabel="Project"
            value={task.projectId ?? NONE}
            onValueChange={(v) => updateTask(task.id, { projectId: v === NONE ? null : v, inbox: v === NONE ? task.inbox : false })}
            options={[{ value: NONE, label: "No project" }, ...projects.filter((p) => !p.archivedAt || p.id === task.projectId).map((p) => ({ value: p.id, label: p.name, color: p.color }))]}
          />
        </Field>
        {/* Full width on phones: a date and a time need more room than half a sheet. */}
        <DateTimeField className="col-span-2 sm:col-span-1" label="Due" iso={task.dueAt} timed={task.timed} onChange={(d, t) => setDates("dueAt", d, t)} />
      </fieldset>

      {showSuggestion && (
        <div className="flex items-center gap-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-xs text-muted">
          <Lightbulb className="size-3.5 shrink-0 text-warning" />
          <span className="min-w-0 flex-1">Suggested priority: {priorityMeta(suggestion.priority).label} ({suggestion.reasons.join(", ")})</span>
          <Button size="sm" onClick={() => updateTask(task.id, { priority: suggestion.priority })}>Apply</Button>
        </div>
      )}

      <fieldset disabled={readOnly} className={cn("min-w-0", viewOnly)}><LabelsField task={task} /></fieldset>

      {/* Less-used fields wait behind one click, so the common case stays short. */}
      <section aria-label="More options">
        <button
          type="button"
          aria-expanded={moreOpen}
          onClick={() => toggleMore(!moreOpen)}
          className="flex w-full items-center gap-1.5 text-xs font-medium text-muted hover:text-ink"
        >
          <ChevronRight className={cn("size-3.5 transition-transform", moreOpen && "rotate-90")} />
          More options
          {!moreOpen && moreSummary && <span className="truncate font-normal text-faint">· {moreSummary}</span>}
        </button>
        {moreOpen && (
          <fieldset disabled={readOnly} className={cn("anim-in mt-3 min-w-0 space-y-4", viewOnly)}>
      <CategoryField task={task} categories={categories} />
      <DateTimeField label="Start" iso={task.startAt} timed={task.timed} onChange={(d, t) => setDates("startAt", d, t)} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <NumberField label="Estimate (min)" value={task.estimateMinutes} onCommit={(v) => updateTask(task.id, { estimateMinutes: v })} />
        <NumberField label="Actual (min)" value={task.actualMinutes} onCommit={(v) => updateTask(task.id, { actualMinutes: v })} />
        <Field label="Reminder">
          <Select
            ariaLabel="Reminder"
            value={task.reminderMinutes === null ? NONE : String(task.reminderMinutes)}
            onValueChange={(v) => updateTask(task.id, { reminderMinutes: v === NONE ? null : Number(v) })}
            options={[
              { value: NONE, label: "Default" },
              { value: "0", label: "No reminder" },
              { value: "5", label: "5 min before" },
              { value: "15", label: "15 min before" },
              { value: "30", label: "30 min before" },
              { value: "60", label: "1 hour before" },
              { value: "1440", label: "1 day before" },
            ]}
          />
        </Field>
      </div>
      <RecurrenceField task={task} />
          </fieldset>
        )}
      </section>

      <section aria-label="Subtasks">
        <h3 className="mb-1 text-xs font-medium text-muted">Subtasks {subtasks.length ? `(${subtasks.filter((s) => s.status === "done").length}/${subtasks.length})` : ""}</h3>
        <ul className="space-y-px">
          {subtasks.map((s) => (
            <li key={s.id} className="group flex items-center gap-2 rounded-md py-1 hover:bg-surface-2/60">
              <fieldset disabled={readOnly} className="contents"><TaskCheck task={s} className="ml-0.5 size-4" /></fieldset>
              <button type="button" onClick={() => useUI.getState().openTask(s.id)} className={cn("min-w-0 flex-1 truncate text-left text-[13px]", s.status === "done" && "text-faint line-through")}>{s.title}</button>
              {!readOnly && <Button size="iconSm" variant="ghost" aria-label={`Delete subtask ${s.title}`} className="opacity-60 group-hover:opacity-100" onClick={() => deleteTasks([s.id])}><X /></Button>}
            </li>
          ))}
        </ul>
        {!task.parentId && !readOnly && <AddLine label="Add subtask" placeholder="Add a subtask" onAdd={(v) => addSubtask(task, v)} />}
      </section>

      <section aria-label="Checklist">
        <h3 className="mb-1 text-xs font-medium text-muted">Checklist {task.checklist.length ? `(${task.checklist.filter((c) => c.done).length}/${task.checklist.length})` : ""}</h3>
        <ul className="space-y-px">
          {task.checklist.map((c) => (
            <li key={c.id} className="group flex items-center gap-2 rounded-md py-1 hover:bg-surface-2/60">
              <fieldset disabled={readOnly} className="contents"><Checkbox className="ml-0.5" checked={c.done} label={c.text} onCheckedChange={(v) => updateTask(task.id, { checklist: task.checklist.map((x) => (x.id === c.id ? { ...x, done: v } : x)) })} /></fieldset>
              <span className={cn("min-w-0 flex-1 truncate text-[13px]", c.done && "text-faint line-through")}>{c.text}</span>
              {!readOnly && <Button size="iconSm" variant="ghost" aria-label={`Remove ${c.text}`} className="opacity-60 group-hover:opacity-100" onClick={() => updateTask(task.id, { checklist: task.checklist.filter((x) => x.id !== c.id) })}><X /></Button>}
            </li>
          ))}
        </ul>
        {!readOnly && <AddLine label="Add checklist item" placeholder="Add an item" onAdd={(v) => updateTask(task.id, { checklist: [...task.checklist, { id: newId(), text: v, done: false }] })} />}
      </section>

      {/* Stays in view while the long form scrolls beneath it. */}
      <div className="sticky -bottom-5 -mx-5 flex flex-wrap gap-1.5 border-t border-line bg-surface px-5 py-3">
        {/* Icons alone on phones, so the bar stays one row; the names remain for screen readers. */}
        <Button size="sm" onClick={() => { useFocus.getState().setTask(task.id); close(); router.push("/focus"); }}><Timer /> <span className="max-[420px]:sr-only">Focus</span></Button>
        {readOnly ? (
          <p className="ml-auto self-center text-xs text-muted">Read-only demo: nothing here can be changed.</p>
        ) : (
          <>
            <Button size="sm" onClick={() => { const id = duplicateTask(task); if (id) useUI.getState().openTask(id); }}><Copy /> <span className="max-[420px]:sr-only">Duplicate</span></Button>
            {task.archivedAt ? (
              <Button size="sm" onClick={() => restoreTasks([task.id])}><ArchiveRestore /> <span className="max-[420px]:sr-only">Restore</span></Button>
            ) : (
              <Button size="sm" onClick={() => { archiveTasks([task.id]); close(); }}><Archive /> <span className="max-[420px]:sr-only">Archive</span></Button>
            )}
            <Button size="sm" variant="danger" className="ml-auto" onClick={() => setConfirm(true)}><Trash2 /> <span className="max-[420px]:sr-only">Delete</span></Button>
          </>
        )}
      </div>
      <Confirm open={confirm && !readOnly} onOpenChange={setConfirm} title="Delete this task?" body={`"${task.title}" and its subtasks will be permanently deleted.`} onConfirm={() => { deleteTasks([task.id]); close(); }} />
    </div>
  );
}

export function TaskDialog() {
  const id = useUI((s) => s.taskId);
  const task = useData((d) => (id ? d.tasks.find((t) => t.id === id) : undefined));
  const readOnly = useReadOnly();
  // Back to whatever opened the task (its title, a menu item, a calendar chip). If that element
  // is gone, for example because the task was just deleted, the main content takes focus instead
  // of the page body, so keyboard users keep their place.
  // Nothing recorded (opened from the keyboard row cursor, a link, or a notification): leave the
  // default alone rather than pull focus somewhere new.
  const restoreFocus = (event: Event) => {
    const target = takeTaskReturnFocus();
    if (!target) return;
    event.preventDefault();
    if (target.isConnected) target.focus({ preventScroll: true });
    else document.getElementById("main")?.focus({ preventScroll: true });
  };
  const close = () => {
    useUI.getState().openTask(null);
    if (location.search.includes("task=")) history.replaceState(null, "", location.pathname);
  };
  return (
    <Dialog open={!!task} onOpenChange={(v) => { if (!v) close(); }} title={task?.parentId ? "Subtask" : "Task details"} description={readOnly ? "Read-only: this shared demo account can't save changes." : "Changes save automatically."}
      onCloseAutoFocus={restoreFocus} className="sm:top-[6dvh] sm:max-h-[88dvh] sm:max-w-xl">
      {task ? <TaskEditor key={task.id} task={task} close={close} /> : null}
    </Dialog>
  );
}
