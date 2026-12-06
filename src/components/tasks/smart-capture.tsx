"use client";

import { CalendarClock, Clock, Flag, Folder, Hash, Repeat, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge, Button, cn, Dialog, Field, Input, Select } from "@/components/ui";
import { createFromParsed } from "@/lib/client/actions";
import { useData, useReadOnly } from "@/lib/client/store";
import { useUI, type QuickAddSeed } from "@/lib/client/ui-store";
import { allDayIso, combine, formatDue, formatMinutes, inputDate, inputTime } from "@/lib/dates";
import { parseTask, type ParsedTask } from "@/lib/parser";
import { describeRecurrence } from "@/lib/recurrence";
import { PRIORITIES, priorityMeta, type Status, type Task } from "@/lib/types";

const NONE = "__none";

function ParsedPreview({ parsed }: { parsed: ParsedTask }) {
  const chips = [
    parsed.dueAt && { icon: <CalendarClock />, text: formatDue({ dueAt: parsed.dueAt, timed: parsed.timed }), color: "#5f7a86" },
    parsed.priority !== null && { icon: <Flag />, text: `${priorityMeta(parsed.priority).label} priority`, color: priorityMeta(parsed.priority).color },
    parsed.estimateMinutes && { icon: <Clock />, text: formatMinutes(parsed.estimateMinutes), color: "#7d6280" },
    parsed.recurrence && { icon: <Repeat />, text: describeRecurrence(parsed.recurrence), color: "#78815b" },
    parsed.projectName && { icon: <Folder />, text: parsed.projectName, color: "#a65d45" },
    ...parsed.labelNames.map((l) => ({ icon: <Hash />, text: l, color: "#b0646f" })),
  ].filter((c): c is { icon: React.JSX.Element; text: string; color: string } => !!c);
  if (!chips.length) return null;
  return (
    <div data-testid="parsed-chips" className="flex flex-wrap gap-1.5">
      {chips.map((c, i) => (
        <Badge key={i} color={c.color} className="[&_svg]:size-3">{c.icon}{c.text}</Badge>
      ))}
    </div>
  );
}

type SmartCaptureProps = { seed?: QuickAddSeed; inbox?: boolean; autoFocus?: boolean; onSaved?: (id: string) => void; showReviewAlways?: boolean };

/**
 * Quick capture with a review step. As you type, phrases are recognised and shown;
 * the review fields can correct anything the parser got wrong before it is saved.
 * A shared demo account can't add tasks, so it gets a short note instead of an input.
 */
export function SmartCapture(props: SmartCaptureProps) {
  const readOnly = useReadOnly();
  if (readOnly) {
    return (
      <p data-testid="capture-read-only" className="flex items-center gap-2 text-[13px] text-muted">
        <Sparkles className="size-4 shrink-0 text-accent" aria-hidden="true" />
        Quick capture turns a sentence like &ldquo;Plan my week tomorrow at 9am, high priority&rdquo; into a task. It&apos;s off in this read-only demo account.
      </p>
    );
  }
  return <SmartCaptureEditor {...props} />;
}

function SmartCaptureEditor({ seed, inbox, autoFocus, onSaved, showReviewAlways }: SmartCaptureProps) {
  const [text, setText] = useState(seed?.text ?? "");
  const [overrides, setOverrides] = useState<{ title?: string; date?: string; time?: string; priority?: number | null; projectId?: string | null }>({});
  const allProjects = useData((d) => d.projects);
  const projects = useMemo(() => allProjects.filter((p) => !p.archivedAt), [allProjects]);
  const parsed = useMemo(() => parseTask(text), [text]);

  const title = overrides.title ?? parsed.title;
  // A date the user typed wins; otherwise a seeded day (a clicked calendar slot) beats the parser's default.
  const typedDate = parsed.tokens.some((t) => t.kind === "date" || t.kind === "recurrence");
  const parsedDate = parsed.dueAt ? inputDate(parsed.dueAt, parsed.timed) : "";
  const date = overrides.date ?? (typedDate ? parsedDate : seed?.dueDay || parsedDate);
  const time = overrides.time ?? (parsed.dueAt ? inputTime(parsed.dueAt, parsed.timed) : "");
  // "Default" (null) means: use the default priority from Settings, even if the text named one.
  const priority = overrides.priority !== undefined ? overrides.priority : parsed.priority;
  const projectId = overrides.projectId !== undefined ? overrides.projectId : (seed?.projectId ?? null);
  const tooLong = title.trim().length > 500;
  const ready = title.trim().length > 0 && !tooLong;

  const save = () => {
    if (!ready) return;
    const final: ParsedTask = { ...parsed, title: title.trim(), priority: (priority ?? null) as ParsedTask["priority"] };
    const extra: Partial<Task> = {
      dueAt: date ? (combine(date, time) ?? allDayIso(date)) : null,
      timed: !!(date && time),
      inbox: !!inbox && !projectId && !parsed.projectName,
    };
    if (projectId) extra.projectId = projectId;
    if (seed?.status) {
      extra.status = seed.status as Status;
      // Added straight to the Completed column: it counts as finished now.
      if (seed.status === "done") extra.completedAt = new Date().toISOString();
    }
    const id = createFromParsed(final, extra);
    // Not saved (say, a read-only demo account): keep what was typed rather than pretend.
    if (!id) return;
    setText("");
    setOverrides({});
    onSaved?.(id);
  };

  const showReview = showReviewAlways || text.trim().length > 0;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      className="space-y-3"
    >
      <div className="relative">
        <Sparkles className="pointer-events-none absolute top-3 left-3 size-4 text-accent" />
        <input
          autoFocus={autoFocus}
          aria-label="Describe your task"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOverrides({});
          }}
          placeholder="Finish database assignment tomorrow at 6 PM, high priority"
          className="h-10 w-full rounded-xl border border-line-strong bg-surface-2/70 pr-3 pl-9 text-sm placeholder:text-faint transition-colors focus:border-accent focus:outline-none"
        />
      </div>
      {!showReview && <p className="text-xs text-faint">Try dates, times, <code>high priority</code>, <code>every monday</code>, <code>for 30 min</code>, <code>#project</code> or <code>@label</code>.</p>}
      {showReview && (
        <div className={cn("anim-in space-y-3 rounded-xl border border-line bg-surface-2/30 p-3")}>
          <ParsedPreview parsed={parsed} />
          <Field label="Title" error={tooLong ? `Titles can be up to 500 characters (this is ${title.trim().length}). Move the rest into the description.` : undefined}>
            <Input aria-label="Review title" value={title} onChange={(e) => setOverrides((o) => ({ ...o, title: e.target.value }))} />
          </Field>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Field label="Due date">
              <Input aria-label="Review due date" type="date" value={date} onChange={(e) => setOverrides((o) => ({ ...o, date: e.target.value }))} />
            </Field>
            <Field label="Time">
              <Input aria-label="Review time" type="time" value={time} disabled={!date} onChange={(e) => setOverrides((o) => ({ ...o, time: e.target.value }))} />
            </Field>
            <Field label="Priority">
              <Select
                ariaLabel="Review priority"
                value={priority === null || priority === undefined ? NONE : String(priority)}
                onValueChange={(v) => setOverrides((o) => ({ ...o, priority: v === NONE ? null : Number(v) }))}
                options={[{ value: NONE, label: "Default" }, ...PRIORITIES.filter((p) => p.id !== 0).map((p) => ({ value: String(p.id), label: p.label, color: p.color }))]}
              />
            </Field>
            <Field label="Project">
              <Select
                ariaLabel="Review project"
                value={projectId ?? NONE}
                onValueChange={(v) => setOverrides((o) => ({ ...o, projectId: v === NONE ? null : v }))}
                options={[{ value: NONE, label: parsed.projectName ? `${parsed.projectName} (new)` : "None" }, ...projects.map((p) => ({ value: p.id, label: p.name, color: p.color }))]}
              />
            </Field>
          </div>
          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={!ready}>Save task</Button>
          </div>
        </div>
      )}
    </form>
  );
}

export function QuickAddDialog() {
  const seed = useUI((s) => s.quickAdd);
  const openQuickAdd = useUI((s) => s.openQuickAdd);
  return (
    <Dialog open={seed !== null} onOpenChange={(v) => { if (!v) openQuickAdd(null); }} title="New task" className="sm:max-w-xl">
      {seed !== null && <SmartCapture seed={seed} autoFocus inbox={!seed.projectId && !seed.dueDay && !seed.status} onSaved={() => openQuickAdd(null)} />}
    </Dialog>
  );
}
