"use client";

import { Writable } from "@/components/writable";
import { Archive, ArchiveRestore, ArrowLeft, CalendarClock, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { ProjectDialog } from "@/components/forms";
import { EntityIcon } from "@/components/icons";
import { Kanban } from "@/components/tasks/kanban";
import { TaskList } from "@/components/tasks/task-list";
import { Button, buttonStyles, Card, Confirm, Empty, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Progress, Segmented } from "@/components/ui";
import { projectProgress } from "@/lib/analytics";
import { nowIso } from "@/lib/client/actions";
import { dispatch, useData } from "@/lib/client/store";
import { useUI } from "@/lib/client/ui-store";
import { format, fromKey } from "@/lib/dates";

export default function ProjectPage() {
  const params = useParams<{ id: string }>();
  // Offline, one cached shell answers for every project, so its id comes from the address bar.
  // (App pages only ever render in the browser, so location is always available here.)
  const id = params.id === "__shell__" ? location.pathname.split("/").pop()! : params.id;
  const router = useRouter();
  const project = useData((d) => d.projects.find((p) => p.id === id));
  const tasks = useData((d) => d.tasks);
  const [view, setView] = useState<"list" | "board">("list");
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);

  if (!project) {
    return (
      <Card>
        <Empty icon={<EntityIcon name="folder" />} title="Project not found" body="It may have been deleted." action={<Link href="/projects" className={buttonStyles()}>Back to projects</Link>} />
      </Card>
    );
  }
  const prog = projectProgress(project, tasks);
  return (
    <>
      <Link href="/projects" className="mb-3 inline-flex items-center gap-1 text-xs text-muted hover:text-ink"><ArrowLeft className="size-3" /> Projects</Link>
      <header className="mb-4 flex flex-wrap items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl" style={{ background: `${project.color}1f`, color: project.color }}><EntityIcon name={project.icon} className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold tracking-tight">{project.name}</h1>
          {project.description && <p className="mt-0.5 text-[13px] text-muted">{project.description}</p>}
          {project.deadline && <p className="mt-1 flex items-center gap-1.5 text-xs text-faint"><CalendarClock className="size-3" /> Due {format(fromKey(project.deadline), "MMM d, yyyy")}</p>}
        </div>
        <div className="flex items-center gap-2">
          <Segmented value={view} onChange={setView} options={[{ value: "list", label: "List" }, { value: "board", label: "Board" }]} />
          <Writable><Button variant="primary" onClick={() => useUI.getState().openQuickAdd({ projectId: project.id })}><Plus /> Task</Button></Writable>
          <Writable><Menu>
            <MenuTrigger asChild><Button size="icon" aria-label="Project actions"><MoreHorizontal /></Button></MenuTrigger>
            <MenuContent>
              <MenuItem onSelect={() => setEditing(true)}><Pencil /> Edit</MenuItem>
              {project.archivedAt ? (
                <MenuItem onSelect={() => dispatch({ type: "project.update", id: project.id, patch: { archivedAt: null } })}><ArchiveRestore /> Restore</MenuItem>
              ) : (
                <MenuItem onSelect={() => dispatch({ type: "project.update", id: project.id, patch: { archivedAt: nowIso() } })}><Archive /> Archive</MenuItem>
              )}
              <MenuSeparator />
              <MenuItem danger onSelect={() => setConfirm(true)}><Trash2 /> Delete</MenuItem>
            </MenuContent>
          </Menu></Writable>
        </div>
      </header>
      <Card className="mb-4 px-4 py-3">
        <div className="mb-1.5 flex justify-between text-xs text-muted">
          <span>{prog.done} of {prog.total} tasks done</span>
          <span className="tabular font-medium text-ink">{prog.percent}%</span>
        </div>
        <Progress value={prog.percent} color={project.color} label="Project progress" />
      </Card>
      {view === "list" ? <TaskList projectId={project.id} /> : <Kanban projectId={project.id} />}
      <ProjectDialog open={editing} onOpenChange={setEditing} project={project} />
      <Confirm open={confirm} onOpenChange={setConfirm} title="Delete this project?" body={`"${project.name}" will be permanently deleted. Its tasks are kept and become project-less.`} onConfirm={() => { dispatch({ type: "project.delete", id: project.id }); router.push("/projects"); }} />
    </>
  );
}
