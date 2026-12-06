"use client";

import { Writable } from "@/components/writable";
import { CalendarClock, Check, FolderKanban, Goal as GoalIcon, MoreHorizontal, Pencil, Plus, Trash2, Trophy, Wand2, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { GoalDialog } from "@/components/forms";
import { Badge, Button, Card, Checkbox, cn, Confirm, Empty, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, PageHeader, Progress, Segmented } from "@/components/ui";
import { goalProgress } from "@/lib/analytics";
import { breakdownGoal } from "@/lib/assistant";
import { newId, nowIso } from "@/lib/client/actions";
import { dispatch, useData, useReadOnly } from "@/lib/client/store";
import { diffDaysKey, format, fromKey, todayKey } from "@/lib/dates";
import type { Command } from "@/lib/commands";
import type { Goal } from "@/lib/types";

function GoalCard({ goal }: { goal: Goal }) {
  const tasks = useData((d) => d.tasks);
  const projects = useData((d) => d.projects);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [text, setText] = useState("");
  // A read-only demo account sees progress and milestones but can't change them.
  const readOnly = useReadOnly();
  const prog = goalProgress(goal, tasks);
  const left = goal.targetDate ? diffDaysKey(goal.targetDate, todayKey()) : null;
  const linked = projects.filter((p) => goal.projectIds.includes(p.id));
  // Progress blends two kinds of step, so say which, or the count will not match what is on the card.
  const doneMilestones = goal.milestones.filter((m) => m.doneAt).length;
  const linkedTotal = prog.total - goal.milestones.length;
  const parts = [goal.milestones.length ? `${doneMilestones} of ${goal.milestones.length} milestones` : null, linkedTotal ? `${prog.done - doneMilestones} of ${linkedTotal} project tasks` : null].filter(Boolean);
  const progressLabel = parts.join(", ") || "No milestones yet";

  const addMilestone = () => {
    const title = text.trim();
    if (!title) return;
    dispatch({ type: "milestone.create", data: { id: newId(), goalId: goal.id, title, position: goal.milestones.length } });
    setText("");
  };
  const suggest = () => {
    const { steps } = breakdownGoal(goal.title);
    dispatch(...steps.map((title, i): Command => ({ type: "milestone.create", data: { id: newId(), goalId: goal.id, title, position: goal.milestones.length + i } })));
  };

  return (
    <Card data-testid="goal-card" className="p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-medium">{goal.title}</h2>
            {goal.status === "achieved" && <Badge color="#78815b"><Trophy className="size-3" /> Achieved</Badge>}
            {goal.status === "dropped" && <Badge>Dropped</Badge>}
          </div>
          {goal.description && <p className="mt-0.5 text-[13px] text-muted">{goal.description}</p>}
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-faint">
            {goal.targetDate && (
              <span className={cn("flex items-center gap-1", left! < 0 && goal.status === "active" && "text-danger")}>
                <CalendarClock className="size-3" /> {format(fromKey(goal.targetDate), "MMM d, yyyy")}
                {goal.status === "active" && left !== null && (left < 0 ? ` · ${-left}d past target` : ` · ${left}d left`)}
              </span>
            )}
            {linked.map((p) => (
              <Link key={p.id} href={`/projects/${p.id}`} className="flex items-center gap-1 hover:text-ink"><FolderKanban className="size-3" style={{ color: p.color }} />{p.name}</Link>
            ))}
          </div>
        </div>
        <Writable><Menu>
          <MenuTrigger asChild><Button size="iconSm" variant="ghost" aria-label={`Actions for ${goal.title}`}><MoreHorizontal /></Button></MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={() => setEditing(true)}><Pencil /> Edit</MenuItem>
            {goal.status !== "achieved" && <MenuItem onSelect={() => dispatch({ type: "goal.update", id: goal.id, patch: { status: "achieved" } })}><Trophy /> Mark achieved</MenuItem>}
            {goal.status !== "active" && <MenuItem onSelect={() => dispatch({ type: "goal.update", id: goal.id, patch: { status: "active" } })}><GoalIcon /> Reactivate</MenuItem>}
            {goal.status === "active" && <MenuItem onSelect={() => dispatch({ type: "goal.update", id: goal.id, patch: { status: "dropped" } })}><X /> Drop</MenuItem>}
            <MenuSeparator />
            <MenuItem danger onSelect={() => setConfirm(true)}><Trash2 /> Delete</MenuItem>
          </MenuContent>
        </Menu></Writable>
      </div>
      <div className="mt-3">
        <div className="mb-1 flex justify-between text-xs text-muted">
          <span>{progressLabel}</span>
          <span className="tabular font-medium text-ink">{prog.percent}%</span>
        </div>
        <Progress value={prog.percent} color={goal.color} label={`${goal.title} progress`} />
      </div>
      <ul className="mt-3 space-y-px">
        {goal.milestones.map((m) => (
          <li key={m.id} className="group flex items-center gap-2 rounded-md py-1">
            <fieldset disabled={readOnly} className="contents"><Checkbox checked={!!m.doneAt} label={m.title} onCheckedChange={(v) => dispatch({ type: "milestone.update", id: m.id, patch: { doneAt: v ? nowIso() : null } })} /></fieldset>
            <span className={cn("min-w-0 flex-1 truncate text-[13px]", m.doneAt && "text-faint line-through")}>{m.title}</span>
            {!readOnly && <Button size="iconSm" variant="ghost" aria-label={`Remove ${m.title}`} className="opacity-50 group-hover:opacity-100" onClick={() => dispatch({ type: "milestone.delete", id: m.id })}><X /></Button>}
          </li>
        ))}
      </ul>
      {!readOnly && <div className="mt-1.5 flex items-center gap-2">
        <Plus className="size-3.5 shrink-0 text-faint" />
        <input aria-label={`Add milestone to ${goal.title}`} value={text} placeholder="Add a milestone" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addMilestone(); } }} onBlur={addMilestone} className="h-7 min-w-0 flex-1 bg-transparent text-[13px] placeholder:text-faint focus:outline-none" />
        {goal.milestones.length === 0 && <Button size="sm" variant="ghost" onClick={suggest}><Wand2 /> Suggest steps</Button>}
      </div>}
      {!readOnly && prog.percent === 100 && goal.status === "active" && prog.total > 0 && (
        <div className="mt-3 flex items-center justify-between rounded-lg border border-line bg-surface-2/50 px-3 py-2 text-[13px]">
          <span>Every step is done.</span>
          <Button size="sm" variant="primary" onClick={() => dispatch({ type: "goal.update", id: goal.id, patch: { status: "achieved" } })}><Check /> Mark achieved</Button>
        </div>
      )}
      <GoalDialog key={goal.projectIds.join()} open={editing} onOpenChange={setEditing} goal={goal} />
      <Confirm open={confirm} onOpenChange={setConfirm} title="Delete this goal?" body={`"${goal.title}" and its milestones will be permanently deleted. Linked projects are not affected.`} onConfirm={() => dispatch({ type: "goal.delete", id: goal.id })} />
    </Card>
  );
}

export default function GoalsPage() {
  const goals = useData((d) => d.goals);
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState<"active" | "achieved" | "dropped">("active");
  const list = useMemo(() => goals.filter((g) => g.status === view).sort((a, b) => (a.targetDate ?? "9").localeCompare(b.targetDate ?? "9")), [goals, view]);
  return (
    <>
      <PageHeader title="Goals" subtitle="The long game, broken into steps." actions={<><Segmented value={view} onChange={setView} options={[{ value: "active", label: "Active" }, { value: "achieved", label: "Achieved" }, { value: "dropped", label: "Dropped" }]} /><Writable><Button variant="primary" onClick={() => setCreating(true)}><Plus /> New goal</Button></Writable></>} />
      {list.length ? (
        <div className="grid gap-3 lg:grid-cols-2">{list.map((g) => <GoalCard key={g.id} goal={g} />)}</div>
      ) : (
        <Card><Empty icon={<GoalIcon />} title={view === "active" ? "No active goals" : `No ${view} goals`} body={view === "active" ? "Set a target date, add milestones and link projects to track real progress." : undefined} action={view === "active" ? <Writable><Button variant="primary" onClick={() => setCreating(true)}>Set your first goal</Button></Writable> : undefined} /></Card>
      )}
      <GoalDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}
