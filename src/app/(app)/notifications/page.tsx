"use client";

import { Writable } from "@/components/writable";
import { AlarmClock, AlertTriangle, Bell, CheckCheck, Info, Repeat, Timer, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { Button, Card, cn, Empty, PageHeader } from "@/components/ui";
import { nowIso } from "@/lib/client/actions";
import { dispatch, isReadOnly, useData } from "@/lib/client/store";
import { useUI } from "@/lib/client/ui-store";
import { at, format } from "@/lib/dates";
import type { AppNotification, NotificationType } from "@/lib/types";

const ICON: Record<NotificationType, React.ReactNode> = {
  reminder: <AlarmClock className="text-info" />,
  overdue: <AlertTriangle className="text-danger" />,
  habit: <Repeat className="text-accent" />,
  focus: <Timer className="text-accent" />,
  system: <Info className="text-muted" />,
};

export default function NotificationsPage() {
  const router = useRouter();
  const all = useData((d) => d.notifications);
  const list = useMemo(() => all.filter((n) => !n.dismissedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [all]);
  const unread = list.filter((n) => !n.readAt).length;

  const open = (n: AppNotification) => {
    // A read-only demo account can open a notification, but its read state isn't saved.
    if (!n.readAt && !isReadOnly()) dispatch({ type: "notification.read", id: n.id, at: nowIso() });
    if (!n.href) return;
    const taskId = new URL(n.href, location.origin).searchParams.get("task");
    if (taskId) useUI.getState().openTask(taskId);
    else router.push(n.href);
  };

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle={unread ? `${unread} unread` : "You're all caught up"}
        actions={list.length > 0 ? (
          <>
            <Writable>
              <Button size="sm" disabled={!unread} onClick={() => dispatch({ type: "notification.readAll", at: nowIso() })}><CheckCheck /> Mark all read</Button>
              <Button size="sm" onClick={() => dispatch({ type: "notification.clear", at: nowIso() })}><Trash2 /> Clear</Button>
            </Writable>
          </>
        ) : undefined}
      />
      <Card className="overflow-hidden">
        {list.length ? (
          <ul className="divide-y divide-line">
            {list.map((n) => (
              <li key={n.id} data-testid="notification" className={cn("group flex items-start gap-3 px-4 py-2.5 transition-colors hover:bg-surface-2/60", !n.readAt && "bg-accent/5")}>
                <span className="mt-0.5 [&_svg]:size-4">{ICON[n.type]}</span>
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => open(n)}>
                  <p className={cn("truncate text-[13px]", !n.readAt && "font-medium")}>{n.title}</p>
                  {n.body && <p className="truncate text-xs text-muted">{n.body}</p>}
                  <p className="tabular mt-0.5 text-[11px] text-faint">{format(at(n.createdAt), "MMM d, h:mm a")}</p>
                </button>
                <Writable><Button size="iconSm" variant="ghost" aria-label={`Dismiss ${n.title}`} className="opacity-60 group-hover:opacity-100" onClick={() => dispatch({ type: "notification.delete", id: n.id, at: nowIso() })}><X /></Button></Writable>
              </li>
            ))}
          </ul>
        ) : (
          <Empty icon={<Bell />} title="No notifications" body="Reminders, overdue alerts, habit nudges and focus sessions appear here. Choose which ones in Settings." />
        )}
      </Card>
    </>
  );
}
