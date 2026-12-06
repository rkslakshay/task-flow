"use client";

import { Writable } from "@/components/writable";
import { Check, Inbox as InboxIcon } from "lucide-react";
import { useMemo } from "react";
import { SmartCapture } from "@/components/tasks/smart-capture";
import { TaskRow } from "@/components/tasks/task-row";
import { Button, Card, Empty, PageHeader, Tip } from "@/components/ui";
import { updateTask } from "@/lib/client/actions";
import { useData } from "@/lib/client/store";
import { sortTasks } from "@/lib/task-utils";

export default function InboxPage() {
  const tasks = useData((d) => d.tasks);
  const inbox = useMemo(() => sortTasks(tasks.filter((t) => t.inbox && !t.parentId && !t.archivedAt && t.status !== "done"), "created"), [tasks]);
  return (
    <>
      <PageHeader title="Inbox" subtitle="Capture first, sort later. Everything is understood on this device." />
      <Card className="mb-4 p-4">
        <SmartCapture inbox autoFocus />
      </Card>
      <Card>
        {inbox.length ? (
          <ul className="divide-y divide-line">
            {inbox.map((t) => (
              <li key={t.id} className="flex items-center">
                <div className="min-w-0 flex-1"><TaskRow task={t} /></div>
                <Writable>
                  <Tip label="Mark as sorted: moves it out of the inbox">
                    <Button variant="ghost" size="iconSm" className="mr-2" aria-label={`Mark ${t.title} as sorted`} onClick={() => updateTask(t.id, { inbox: false })}><Check /></Button>
                  </Tip>
                </Writable>
              </li>
            ))}
          </ul>
        ) : (
          <Empty icon={<InboxIcon />} title="Inbox zero" body="New tasks without a project land here until you sort them." />
        )}
      </Card>
    </>
  );
}
