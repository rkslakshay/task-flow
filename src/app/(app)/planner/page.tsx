"use client";

import { AlertTriangle, ArrowRight, CalendarCheck, CalendarClock, CheckCircle2, Lock, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { TaskCheck } from "@/components/tasks/task-row";
import { Badge, Button, Card, CardHeader, Checkbox, cn, Empty, PageHeader, Progress, Segmented, Tip } from "@/components/ui";
import { nowIso, rescheduleOverdue } from "@/lib/client/actions";
import { overdueTasks } from "@/lib/analytics";
import { dispatch, useData, useReadOnly } from "@/lib/client/store";
import { useUI } from "@/lib/client/ui-store";
import type { Command } from "@/lib/commands";
import { addDaysKey, allDayIso, format, formatMinutes, fromKey, isoAt, todayKey } from "@/lib/dates";
import { forecast, formatSlot, planDay, slotToIso } from "@/lib/planner";
import { priorityMeta } from "@/lib/types";

/** The planner only proposes. Nothing moves until the user reviews the list and applies it. */
export default function PlannerPage() {
  const tasks = useData((d) => d.tasks);
  const settings = useData((d) => d.user.settings);
  const today = todayKey();
  const [offset, setOffset] = useState<"0" | "1">("0");
  const day = addDaysKey(today, Number(offset));
  const plan = useMemo(() => planDay({ tasks, day, settings, todayKey: today }), [tasks, day, settings, today]);
  const days = useMemo(() => forecast(tasks, today, 7, settings), [tasks, today, settings]);
  const suggested = plan.slots.filter((s) => !s.fixed);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  // A read-only demo account sees the same suggested plan, as a preview it can't apply.
  const readOnly = useReadOnly();
  const taskOf = (id: string) => tasks.find((t) => t.id === id);
  const overdueCount = useMemo(() => overdueTasks(tasks).length, [tasks]);

  const apply = () => {
    const at = nowIso();
    const chosen = suggested.filter((s) => !excluded.has(s.taskId));
    const cmds: Command[] = chosen.map((s) => {
      const t = taskOf(s.taskId)!;
      // Keep any existing deadline; express all-day deadlines at the end of the working day.
      const patch: Record<string, unknown> = { startAt: slotToIso(day, s.startMin), timed: true };
      if (t.dueAt && !t.timed) {
        const [h, m] = settings.workEnd.split(":").map(Number);
        patch.dueAt = isoAt(t.dueAt.slice(0, 10), h, m);
      }
      return { type: "task.update", id: s.taskId, patch: patch as never, at };
    });
    if (!dispatch(...cmds)) return;
    setExcluded(new Set());
    toast.success(`${chosen.length} task${chosen.length === 1 ? "" : "s"} scheduled`, {
      action: {
        label: "Undo",
        onClick: () => {
          const undoAt = nowIso();
          dispatch(...chosen.map((s): Command => {
            const t = taskOf(s.taskId)!;
            return { type: "task.update", id: t.id, patch: { startAt: t.startAt, dueAt: t.dueAt, timed: t.timed }, at: undoAt };
          }));
        },
      },
    });
  };

  const moveToTomorrow = (id: string) => {
    const t = taskOf(id);
    if (!t) return;
    dispatch({ type: "task.update", id, patch: { dueAt: allDayIso(addDaysKey(day, 1)), startAt: null, timed: false }, at: nowIso() });
  };

  const loadPct = plan.capacityMinutes ? ((plan.fixedMinutes + plan.plannedMinutes) / plan.capacityMinutes) * 100 : 0;
  const chosenCount = suggested.filter((s) => !excluded.has(s.taskId)).length;

  return (
    <>
      <PageHeader
        title="Day Planner"
        subtitle={readOnly ? "A suggested order, shown as a preview: this shared demo account can't apply it." : "A suggested order. Nothing changes until you apply it."}
        actions={<Segmented value={offset} onChange={setOffset} options={[{ value: "0", label: "Today" }, { value: "1", label: "Tomorrow" }]} />}
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="space-y-4">
          {overdueCount > 0 && (
            <div role="status" data-testid="overdue-banner" className="flex flex-wrap items-center gap-2 rounded-xl border border-danger/30 bg-danger/8 px-4 py-3 text-[13px]">
              <AlertTriangle className="size-4 shrink-0 text-danger" />
              <p className="min-w-0 flex-1 basis-[16rem]">
                <span className="font-medium">{overdueCount} overdue task{overdueCount === 1 ? "" : "s"}.</span> <span className="text-muted">{readOnly ? "They can't be moved in this read-only demo." : "Move them all at once; times still ahead are kept."}</span>
              </p>
              {!readOnly && (
                <>
                  <Button size="sm" onClick={() => rescheduleOverdue(today)}>Move to today</Button>
                  <Button size="sm" onClick={() => rescheduleOverdue(addDaysKey(today, 1))}>Move to tomorrow</Button>
                </>
              )}
            </div>
          )}
          {plan.afterHours && (
            <div role="status" data-testid="after-hours" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/50 px-4 py-3 text-[13px]">
              <p className="text-muted">Today&apos;s working hours are over, so nothing new can be scheduled. Plan tomorrow instead, or extend your hours in Settings.</p>
              <Button size="sm" onClick={() => setOffset("1")}>Plan tomorrow</Button>
            </div>
          )}
          {plan.overloaded && (
            <div role="status" data-testid="overload-warning" className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-[13px]">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
              <div>
                <p className="font-medium">This day is overloaded</p>
                <p className="text-muted">About {formatMinutes(plan.overloadMinutes)} of work due by then will not fit. Move something below, or reduce what you commit to.</p>
              </div>
            </div>
          )}
          <Card>
            <CardHeader
              title={`Suggested plan for ${format(fromKey(day), "EEEE, MMM d")}`}
              subtitle={`${settings.workStart} to ${settings.workEnd}, ${formatMinutes(plan.capacityMinutes)} capacity`}
              action={suggested.length === 0 ? undefined : readOnly ? <span data-testid="plan-preview"><Badge>Preview only</Badge></span> : <Button size="sm" variant="primary" disabled={!chosenCount} onClick={apply}><CalendarCheck /> Apply {chosenCount}</Button>}
            />
            <div className="px-4 pb-2">
              <Progress value={loadPct} color={loadPct > 100 ? "var(--danger)" : undefined} label="Planned time as a share of capacity" />
            </div>
            {plan.slots.length ? (
              <ol className="divide-y divide-line pb-1" data-testid="plan-slots">
                {plan.slots.map((s) => {
                  const t = taskOf(s.taskId);
                  if (!t) return null;
                  return (
                    <li key={s.taskId} className={cn("flex items-start gap-3 px-4 py-2.5", excluded.has(s.taskId) && "opacity-45")}>
                      {s.fixed ? (
                        <Tip label="Already scheduled: the plan works around it"><span className="mt-0.5"><Lock className="size-3.5 text-faint" /></span></Tip>
                      ) : readOnly ? null : (
                        <Checkbox className="mt-0.5" label={`Include ${s.title}`} checked={!excluded.has(s.taskId)} onCheckedChange={(v) => setExcluded((prev) => { const n = new Set(prev); if (v) n.delete(s.taskId); else n.add(s.taskId); return n; })} />
                      )}
                      <span className="tabular w-16 shrink-0 pt-px text-xs text-muted">{formatSlot(s.startMin)}</span>
                      <div className="min-w-0 flex-1">
                        <button type="button" className="block max-w-full truncate text-left text-[13px] hover:underline" onClick={() => useUI.getState().openTask(t.id)}>{s.title}</button>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span className="tabular text-xs text-faint">{formatMinutes(s.endMin - s.startMin)}</span>
                          {t.priority > 0 && <Badge color={priorityMeta(t.priority).color}>{priorityMeta(t.priority).label}</Badge>}
                          {s.reasons.slice(0, 2).map((r) => <span key={r} className="text-xs text-faint">· {r}</span>)}
                        </div>
                      </div>
                      <TaskCheck task={t} />
                    </li>
                  );
                })}
              </ol>
            ) : (
              <Empty icon={<Sparkles />} title="Nothing to plan" body="Add due dates or set a priority of Medium or above, and tasks will appear here." />
            )}
          </Card>
          {plan.unplanned.length > 0 && (
            <Card>
              <CardHeader title="Did not fit" subtitle="Lowest ranked, or too long for the remaining time" />
              <ul className="divide-y divide-line pb-1" data-testid="plan-unplanned">
                {plan.unplanned.map((u) => (
                  <li key={u.task.id} className="flex items-center gap-3 px-4 py-2">
                    <button type="button" className="min-w-0 flex-1 truncate text-left text-[13px] hover:underline" onClick={() => useUI.getState().openTask(u.task.id)}>{u.task.title}</button>
                    <span className="tabular shrink-0 text-xs text-faint">{formatMinutes(u.minutes)}</span>
                    {!readOnly && <Button size="sm" variant="ghost" onClick={() => moveToTomorrow(u.task.id)}><ArrowRight /> Next day</Button>}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <Card className="self-start">
          <CardHeader title="Next 7 days" subtitle={`Load vs ${formatMinutes(settings.dayCapacityMinutes)} a day`} action={<CalendarClock className="size-3.5 text-faint" />} />
          <ul className="space-y-2.5 px-4 pb-4">
            {days.map((d) => (
              <li key={d.day} data-overloaded={d.overloaded}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className={cn(d.day === today ? "font-medium" : "text-muted")}>{d.day === today ? "Today" : format(fromKey(d.day), "EEE, MMM d")}</span>
                  <span className={cn("tabular flex items-center gap-1", d.overloaded ? "font-medium text-warning" : "text-faint")}>
                    {d.overloaded && <AlertTriangle className="size-3" />}
                    {d.count ? `${formatMinutes(d.minutes)}, ${d.count}` : <CheckCircle2 className="size-3" />}
                  </span>
                </div>
                <Progress value={(d.minutes / d.capacity) * 100} color={d.overloaded ? "var(--warning)" : undefined} label={`Load on ${d.day}`} />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
