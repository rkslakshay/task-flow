"use client";

import { Writable } from "@/components/writable";
import { Kanban } from "@/components/tasks/kanban";
import { PageHeader } from "@/components/ui";

export default function BoardPage() {
  return (
    <>
      <PageHeader title="Board" subtitle={<Writable fallback="Cards by status. This shared demo account is read-only, so cards can't be moved.">Drag cards between columns. Changes save immediately.</Writable>} />
      <Kanban />
    </>
  );
}
