"use client";

import { Writable } from "@/components/writable";
import { CalendarClock, FolderKanban, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ProjectDialog } from "@/components/forms";
import { EntityIcon } from "@/components/icons";
import { Button, Card, cn, Empty, PageHeader, Progress, Segmented } from "@/components/ui";
import { projectProgress } from "@/lib/analytics";
import { useData } from "@/lib/client/store";
import { diffDaysKey, format, fromKey, todayKey } from "@/lib/dates";

export default function ProjectsPage() {
  const projects = useData((d) => d.projects);
  const tasks = useData((d) => d.tasks);
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState<"active" | "archived">("active");
  const list = useMemo(() => projects.filter((p) => (view === "active" ? !p.archivedAt : p.archivedAt)).sort((a, b) => a.name.localeCompare(b.name)), [projects, view]);
  const today = todayKey();
  return (
    <>
      <PageHeader title="Projects" subtitle="Group related work and watch it move." actions={<><Segmented value={view} onChange={setView} options={[{ value: "active", label: "Active" }, { value: "archived", label: "Archived" }]} /><Writable><Button variant="primary" onClick={() => setCreating(true)}><Plus /> New project</Button></Writable></>} />
      {list.length ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((p) => {
            const prog = projectProgress(p, tasks);
            const left = p.deadline ? diffDaysKey(p.deadline, today) : null;
            return (
              <Link key={p.id} href={`/projects/${p.id}`} data-testid="project-card">
                <Card className="h-full p-4 transition-colors hover:border-line-strong">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-8 items-center justify-center rounded-lg" style={{ background: `${p.color}1f`, color: p.color }}><EntityIcon name={p.icon} className="size-4" /></span>
                    <h2 className="min-w-0 flex-1 truncate font-medium">{p.name}</h2>
                  </div>
                  {p.description && <p className="mt-2 line-clamp-2 text-[13px] text-muted">{p.description}</p>}
                  <div className="mt-3.5">
                    <div className="mb-1 flex justify-between text-xs text-faint">
                      <span>{prog.done} of {prog.total} done</span>
                      <span className="tabular">{prog.percent}%</span>
                    </div>
                    <Progress value={prog.percent} color={p.color} label={`${p.name} progress`} />
                  </div>
                  {p.deadline && (
                    <p className={cn("mt-2.5 flex items-center gap-1.5 text-xs", left! < 0 && prog.percent < 100 ? "text-danger" : "text-faint")}>
                      <CalendarClock className="size-3" />
                      {format(fromKey(p.deadline), "MMM d, yyyy")}
                      {prog.percent < 100 && left !== null && (left < 0 ? ` · ${-left}d overdue` : left === 0 ? " · today" : ` · ${left}d left`)}
                    </p>
                  )}
                </Card>
              </Link>
            );
          })}
        </div>
      ) : (
        <Card>
          <Empty icon={<FolderKanban />} title={view === "active" ? "No projects yet" : "No archived projects"} body={view === "active" ? "Projects keep related tasks, deadlines and progress together." : undefined} action={view === "active" ? <Writable><Button variant="primary" onClick={() => setCreating(true)}>Create your first project</Button></Writable> : undefined} />
        </Card>
      )}
      <ProjectDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}
