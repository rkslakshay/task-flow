"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import "@/lib/zod-config";
import { HABIT_ICONS, IconPicker, PROJECT_ICONS } from "@/components/icons";
import { Button, ColorPicker, Dialog, Field, Input, Select, Textarea } from "@/components/ui";
import { newId, nowIso } from "@/lib/client/actions";
import { dispatch, useData } from "@/lib/client/store";
import { PALETTE, type Goal, type Habit, type Project } from "@/lib/types";

const projectForm = z.object({ name: z.string().trim().min(1, "Give the project a name").max(200), description: z.string().max(5000), color: z.string(), icon: z.string(), deadline: z.string() });

export function ProjectDialog({ open, onOpenChange, project, onCreated }: { open: boolean; onOpenChange: (v: boolean) => void; project?: Project; onCreated?: (id: string) => void }) {
  const { register, handleSubmit, control, reset, formState: { errors } } = useForm<z.infer<typeof projectForm>>({
    resolver: zodResolver(projectForm),
    values: { name: project?.name ?? "", description: project?.description ?? "", color: project?.color ?? PALETTE[0], icon: project?.icon ?? "folder", deadline: project?.deadline ?? "" },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={project ? "Edit project" : "New project"}>
      <form
        className="space-y-3.5"
        noValidate
        onSubmit={handleSubmit((v) => {
          const data = { ...v, deadline: v.deadline || null };
          if (project) dispatch({ type: "project.update", id: project.id, patch: data });
          else {
            const id = newId();
            dispatch({ type: "project.create", data: { ...data, id, createdAt: nowIso() } });
            onCreated?.(id);
          }
          reset();
          onOpenChange(false);
        })}
      >
        <Field label="Name" error={errors.name?.message}><Input autoFocus {...register("name")} /></Field>
        <Field label="Description"><Textarea {...register("description")} /></Field>
        <Field label="Deadline"><Input type="date" {...register("deadline")} /></Field>
        <div>
          <p className="mb-1 text-xs font-medium text-muted">Color</p>
          <Controller control={control} name="color" render={({ field }) => <ColorPicker colors={PALETTE} value={field.value} onChange={field.onChange} />} />
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-muted">Icon</p>
          <Controller control={control} name="icon" render={({ field }) => <IconPicker icons={PROJECT_ICONS} value={field.value} onChange={field.onChange} />} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" variant="primary">{project ? "Save" : "Create project"}</Button>
        </div>
      </form>
    </Dialog>
  );
}

const habitForm = z.object({
  name: z.string().trim().min(1, "Give the habit a name").max(200),
  description: z.string().max(2000),
  color: z.string(),
  icon: z.string(),
  frequency: z.enum(["daily", "weekly"]),
  weeklyTarget: z.number().int().min(1).max(7),
  reminderTime: z.string(),
});

export function HabitDialog({ open, onOpenChange, habit }: { open: boolean; onOpenChange: (v: boolean) => void; habit?: Habit }) {
  const { register, handleSubmit, control, watch, reset, formState: { errors } } = useForm<z.infer<typeof habitForm>>({
    resolver: zodResolver(habitForm),
    values: { name: habit?.name ?? "", description: habit?.description ?? "", color: habit?.color ?? PALETTE[0], icon: habit?.icon ?? "repeat", frequency: habit?.frequency ?? "daily", weeklyTarget: habit?.weeklyTarget ?? 3, reminderTime: habit?.reminderTime ?? "" },
  });
  const frequency = watch("frequency");
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={habit ? "Edit habit" : "New habit"}>
      <form
        className="space-y-3.5"
        noValidate
        onSubmit={handleSubmit((v) => {
          const data = { ...v, reminderTime: v.reminderTime || null };
          if (habit) dispatch({ type: "habit.update", id: habit.id, patch: data });
          else dispatch({ type: "habit.create", data: { ...data, id: newId(), createdAt: nowIso() } });
          reset();
          onOpenChange(false);
        })}
      >
        <Field label="Name" error={errors.name?.message}><Input autoFocus placeholder="Read for 20 minutes" {...register("name")} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Frequency">
            <Controller control={control} name="frequency" render={({ field }) => (
              <Select ariaLabel="Frequency" value={field.value} onValueChange={field.onChange} options={[{ value: "daily", label: "Every day" }, { value: "weekly", label: "Times per week" }]} />
            )} />
          </Field>
          {frequency === "weekly" ? (
            <Field label="Times per week" error={errors.weeklyTarget?.message}><Input type="number" min={1} max={7} {...register("weeklyTarget", { valueAsNumber: true })} /></Field>
          ) : (
            <Field label="Reminder"><Input type="time" {...register("reminderTime")} /></Field>
          )}
        </div>
        {frequency === "weekly" && <Field label="Reminder"><Input type="time" {...register("reminderTime")} /></Field>}
        <div>
          <p className="mb-1 text-xs font-medium text-muted">Color</p>
          <Controller control={control} name="color" render={({ field }) => <ColorPicker colors={PALETTE} value={field.value} onChange={field.onChange} />} />
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-muted">Icon</p>
          <Controller control={control} name="icon" render={({ field }) => <IconPicker icons={HABIT_ICONS} value={field.value} onChange={field.onChange} />} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" variant="primary">{habit ? "Save" : "Create habit"}</Button>
        </div>
      </form>
    </Dialog>
  );
}

const goalForm = z.object({ title: z.string().trim().min(1, "Give the goal a title").max(300), description: z.string().max(5000), targetDate: z.string(), color: z.string() });

export function GoalDialog({ open, onOpenChange, goal }: { open: boolean; onOpenChange: (v: boolean) => void; goal?: Goal }) {
  const projects = useData((d) => d.projects);
  const [projectIds, setProjectIds] = useState<string[]>(goal?.projectIds ?? []);
  const { register, handleSubmit, control, reset, formState: { errors } } = useForm<z.infer<typeof goalForm>>({
    resolver: zodResolver(goalForm),
    values: { title: goal?.title ?? "", description: goal?.description ?? "", targetDate: goal?.targetDate ?? "", color: goal?.color ?? PALETTE[0] },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={goal ? "Edit goal" : "New goal"}>
      <form
        className="space-y-3.5"
        noValidate
        onSubmit={handleSubmit((v) => {
          const data = { ...v, targetDate: v.targetDate || null, projectIds };
          if (goal) dispatch({ type: "goal.update", id: goal.id, patch: data });
          else dispatch({ type: "goal.create", data: { ...data, id: newId(), createdAt: nowIso() } });
          reset();
          setProjectIds([]);
          onOpenChange(false);
        })}
      >
        <Field label="Title" error={errors.title?.message}><Input autoFocus placeholder="Run a half marathon" {...register("title")} /></Field>
        <Field label="Description"><Textarea {...register("description")} /></Field>
        <Field label="Target date"><Input type="date" {...register("targetDate")} /></Field>
        <div>
          <p className="mb-1 text-xs font-medium text-muted">Linked projects</p>
          {projects.length ? (
            <div className="flex flex-wrap gap-1">
              {projects.filter((p) => !p.archivedAt).map((p) => {
                const on = projectIds.includes(p.id);
                return (
                  <button key={p.id} type="button" aria-pressed={on} onClick={() => setProjectIds(on ? projectIds.filter((x) => x !== p.id) : [...projectIds, p.id])} className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${on ? "border-accent bg-accent/15" : "border-line text-muted hover:bg-surface-2"}`}>
                    <span className="size-2 rounded-sm" style={{ background: p.color }} />{p.name}
                  </button>
                );
              })}
            </div>
          ) : <p className="text-xs text-faint">No projects yet. Linked project tasks count toward a goal&apos;s progress.</p>}
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-muted">Color</p>
          <Controller control={control} name="color" render={({ field }) => <ColorPicker colors={PALETTE} value={field.value} onChange={field.onChange} />} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" variant="primary">{goal ? "Save" : "Create goal"}</Button>
        </div>
      </form>
    </Dialog>
  );
}
