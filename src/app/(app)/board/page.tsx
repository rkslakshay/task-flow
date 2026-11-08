"use client";

import { Kanban } from "@/components/tasks/kanban";
import { PageHeader } from "@/components/ui";

export default function BoardPage() {
  return (
    <>
      <PageHeader title="Board" subtitle="Drag cards between columns. Changes save immediately." />
      <Kanban />
    </>
  );
}
