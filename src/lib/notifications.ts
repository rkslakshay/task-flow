import { addDaysKey, at, dayKey, format, formatDue, fromKey, isOverdue } from "./dates";
import { habitDueToday } from "./habits";
import type { AppData, NotificationType } from "./types";

export type Alert = { type: NotificationType; title: string; body: string; href: string | null; dedupeKey: string };

const DAY = 86400000;

/**
 * Pure rule evaluation: which alerts are due right now? Dedupe keys include the date,
 * so rescheduling a task legitimately re-arms its reminder.
 */
export function computeAlerts(d: Pick<AppData, "tasks" | "habits" | "habitLogs" | "notifications" | "user">, nowMs: number, todayKey = dayKey(nowMs)): Alert[] {
  const s = d.user.settings;
  const seen = new Set(d.notifications.map((n) => n.dedupeKey));
  const out: Alert[] = [];
  const add = (a: Alert) => {
    if (!seen.has(a.dedupeKey)) {
      seen.add(a.dedupeKey);
      out.push(a);
    }
  };

  const open = d.tasks.filter((t) => t.status !== "done" && !t.archivedAt && !t.parentId);

  if (s.notifyDue) {
    for (const t of open) {
      const href = `/tasks?task=${t.id}`;
      if (t.timed) {
        // Scheduled work reminds before it starts; otherwise before the deadline.
        const iso = t.startAt ?? t.dueAt;
        if (!iso) continue;
        const lead = (t.reminderMinutes ?? s.defaultReminderMinutes) * 60000;
        if (!lead) continue; // 0 means no reminder
        const when = Date.parse(iso);
        if (nowMs >= when - lead && nowMs < when) {
          add({ type: "reminder", title: `Coming up: ${t.title}`, body: `${t.startAt ? "Starts" : "Due"} at ${format(at(iso), "h:mm a")}`, href, dedupeKey: `rem:${t.id}:${iso}` });
        }
      } else if (t.dueAt?.slice(0, 10) === todayKey && t.reminderMinutes !== 0) {
        // All-day tasks remind at the start of the working day.
        const [h, m] = s.workStart.split(":").map(Number);
        if (nowMs >= fromKey(todayKey, h, m).getTime()) {
          add({ type: "reminder", title: `Due today: ${t.title}`, body: "Scheduled for today", href, dedupeKey: `rem:${t.id}:${t.dueAt}` });
        }
      }
    }
  }

  if (s.notifyOverdue) {
    const recentCut = addDaysKey(todayKey, -7);
    const overdue = open.filter((t) => t.dueAt && isOverdue(t, nowMs) && (t.timed ? nowMs - Date.parse(t.dueAt) < 7 * DAY : t.dueAt.slice(0, 10) >= recentCut));
    let fresh = overdue.filter((t) => !seen.has(`over:${t.id}:${t.dueAt}`));
    // A digest speaks for everything overdue when it was sent. Only work going overdue after it
    // may alert again today; finishing some of the backlog must not set off new alerts.
    const digestKey = `over-digest:${todayKey}`;
    const digest = d.notifications.find((n) => n.dedupeKey === digestKey);
    if (digest) fresh = fresh.filter((t) => t.timed && Date.parse(t.dueAt!) > Date.parse(digest.createdAt));
    if (fresh.length > 3) {
      add({ type: "overdue", title: `${fresh.length} tasks are overdue`, body: fresh.slice(0, 3).map((t) => t.title).join(", "), href: "/tasks", dedupeKey: digestKey });
    } else {
      for (const t of fresh) {
        add({ type: "overdue", title: `Overdue: ${t.title}`, body: `Was due ${formatDue(t)}`, href: `/tasks?task=${t.id}`, dedupeKey: `over:${t.id}:${t.dueAt}` });
      }
    }
  }

  if (s.notifyHabits) {
    for (const h of d.habits) {
      if (!h.reminderTime) continue;
      const [hh, mm] = h.reminderTime.split(":").map(Number);
      if (nowMs < fromKey(todayKey, hh, mm).getTime()) continue;
      if (habitDueToday(h, d.habitLogs, todayKey, s.weekStart)) {
        add({ type: "habit", title: `Habit reminder: ${h.name}`, body: "Keep the streak going", href: "/habits", dedupeKey: `habit:${h.id}:${todayKey}` });
      }
    }
  }
  return out;
}
