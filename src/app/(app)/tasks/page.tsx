"use client";

import { Writable } from "@/components/writable";
import { Plus } from "lucide-react";
import { TaskList } from "@/components/tasks/task-list";
import { Button, PageHeader } from "@/components/ui";
import { useUI } from "@/lib/client/ui-store";

export default function TasksPage() {
  return (
    <>
      <PageHeader title="Tasks" subtitle="Search, filter, sort and organise everything you have on." actions={<Writable><Button variant="primary" className="sm:hidden" onClick={() => useUI.getState().openQuickAdd()}><Plus /> New</Button></Writable>} />
      <TaskList />
    </>
  );
}
