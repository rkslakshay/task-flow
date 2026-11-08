/**
 * OPTIONAL demo account, for trying TaskFlow with history already in it. It is never
 * run automatically and writes only to this one clearly labelled account.
 * Refuses to run against a remote database. Usage: npm run db:seed
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { createDb, databaseUrl, runMigrations, schema as s } from "../src/db";
import type { Command } from "../src/lib/commands";
import { hashSecret } from "../src/lib/server/auth";
import { executeCommand } from "../src/lib/server/commands";

const EMAIL = "demo@taskflow.test";
const PASSWORD = "taskflow-demo";

if (!databaseUrl().startsWith("file:")) {
  console.error("Seeding is only allowed on a local database.");
  process.exit(1);
}

const holder = createDb(databaseUrl());
await runMigrations(holder);
const { db } = holder;

await db.delete(s.users).where(eq(s.users.email, EMAIL));
const userId = randomUUID();
await db.insert(s.users).values({
  id: userId,
  email: EMAIL,
  name: "Demo User",
  passwordHash: await hashSecret(PASSWORD),
  recoveryHash: await hashSecret(randomUUID()),
  settings: { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
});

const id = () => randomUUID();
const dayOffset = (n: number, hour = 12) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  d.setHours(hour, 0, 0, 0);
  return d;
};
const iso = (n: number, hour = 12) => dayOffset(n, hour).toISOString();
const allDay = (n: number) => {
  const d = dayOffset(n);
  const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `${k}T00:00:00.000Z`;
};
const key = (n: number) => allDay(n).slice(0, 10);

const cmds: Command[] = [];
const website = id();
const study = id();
const home = id();
cmds.push(
  { type: "project.create", data: { id: website, name: "Portfolio site", description: "Rebuild and launch the personal site.", color: "#2dd4bf", icon: "rocket", deadline: key(21), createdAt: iso(-30) } },
  { type: "project.create", data: { id: study, name: "Database course", description: "Coursework and exam preparation.", color: "#60a5fa", icon: "graduation", deadline: key(12), createdAt: iso(-40) } },
  { type: "project.create", data: { id: home, name: "Home", color: "#fb923c", icon: "home", createdAt: iso(-60) } },
);
const urgent = id();
const errand = id();
cmds.push(
  { type: "label.create", data: { id: urgent, name: "deep work", color: "#a78bfa" } },
  { type: "label.create", data: { id: errand, name: "errand", color: "#f472b6" } },
);

const task = (title: string, extra: Record<string, unknown> = {}, created = -7): Command =>
  ({ type: "task.create", data: { id: id(), title, createdAt: iso(created), position: Date.now() + Math.random() * 1000, ...extra } }) as Command;

cmds.push(
  task("Finish database assignment", { projectId: study, priority: 3, dueAt: iso(1, 18), timed: true, estimateMinutes: 120, labelIds: [urgent], description: "Normalisation and query plan sections remain." }),
  task("Revise transactions chapter", { projectId: study, priority: 2, dueAt: allDay(3), estimateMinutes: 60, status: "in_progress" }),
  task("Book exam slot", { projectId: study, priority: 4, dueAt: allDay(-1), estimateMinutes: 10 }),
  task("Write homepage copy", { projectId: website, priority: 3, dueAt: allDay(0), estimateMinutes: 90, status: "in_progress", labelIds: [urgent] }),
  task("Pick a colour system", { projectId: website, priority: 1, estimateMinutes: 30, status: "in_review" }),
  task("Set up deployment", { projectId: website, priority: 2, dueAt: allDay(5), estimateMinutes: 45, checklist: [{ id: id(), text: "Choose host", done: true }, { id: id(), text: "Connect repository", done: false }, { id: id(), text: "Check the build", done: false }] }),
  task("Morning standup notes", { priority: 1, startAt: iso(0, 9), dueAt: iso(0, 9), timed: true, estimateMinutes: 15, recurrence: { freq: "weekly", interval: 1, weekdays: [1, 2, 3, 4, 5] } }),
  task("Buy groceries", { projectId: home, dueAt: allDay(0), labelIds: [errand], estimateMinutes: 40 }),
  task("Renew car insurance", { projectId: home, priority: 2, dueAt: allDay(6), estimateMinutes: 20 }),
  task("Read that article on indexing", { inbox: true }),
  task("Call the plumber", { inbox: true, priority: 2 }),
);

// Backdated history so analytics have something to show.
const titles = ["Update resume", "Fix contact form", "Tidy the desk", "Reply to emails", "Draft blog post", "Review pull request", "Plan the week", "Clear downloads", "Sketch layouts", "Pay electricity bill"];
for (let i = 0; i < 80; i++) {
  const back = -Math.floor(Math.random() * 75) - 1;
  const pr = Math.floor(Math.random() * 5);
  const est = [15, 30, 45, 60][i % 4];
  cmds.push(
    task(titles[i % titles.length], {
      projectId: [website, study, home, null][i % 4],
      priority: pr,
      status: "done",
      completedAt: iso(back, 10 + (i % 8)),
      dueAt: i % 3 ? allDay(back + (i % 2)) : null,
      estimateMinutes: est,
      actualMinutes: Math.round(est * (0.8 + Math.random() * 0.7)),
    }, back - 3),
  );
}

const read = id();
const run = id();
const gym = id();
cmds.push(
  { type: "habit.create", data: { id: read, name: "Read 20 minutes", color: "#60a5fa", icon: "book", frequency: "daily", weeklyTarget: 1, reminderTime: "21:00", createdAt: iso(-45) } },
  { type: "habit.create", data: { id: run, name: "Morning walk", color: "#2dd4bf", icon: "leaf", frequency: "daily", weeklyTarget: 1, reminderTime: null, createdAt: iso(-30) } },
  { type: "habit.create", data: { id: gym, name: "Gym", color: "#fb923c", icon: "dumbbell", frequency: "weekly", weeklyTarget: 3, reminderTime: null, createdAt: iso(-45) } },
);
for (let i = 1; i < 45; i++) {
  if (i < 9 || Math.random() < 0.7) cmds.push({ type: "habit.log", habitId: read, date: key(-i), done: true });
  if (i < 30 && Math.random() < 0.55) cmds.push({ type: "habit.log", habitId: run, date: key(-i), done: true });
  if (i % 7 < 3) cmds.push({ type: "habit.log", habitId: gym, date: key(-i), done: true });
}

for (let i = 0; i < 26; i++) {
  const back = -Math.floor(Math.random() * 14);
  const start = dayOffset(back, 9 + (i % 8));
  if (start.getTime() > Date.now()) continue;
  cmds.push({
    type: "focus.create",
    data: { id: id(), taskId: null, kind: "pomodoro", plannedSeconds: 1500, actualSeconds: 1500, completed: true, startedAt: start.toISOString(), endedAt: new Date(start.getTime() + 1500000).toISOString() },
  });
}

const goal = id();
cmds.push({ type: "goal.create", data: { id: goal, title: "Launch my portfolio", description: "Be live with three case studies.", targetDate: key(45), color: "#2dd4bf", projectIds: [website], createdAt: iso(-30) } });
["Define the audience", "Write three case studies", "Design and build", "Launch and share"].forEach((title, position) =>
  cmds.push({ type: "milestone.create", data: { id: id(), goalId: goal, title, position, doneAt: position === 0 ? iso(-20) : null } }),
);

await db.transaction(async (tx) => {
  for (const c of cmds) await executeCommand(tx, userId, c);
});
holder.client.close();
console.log(`Demo account ready: ${EMAIL} / ${PASSWORD} (${cmds.length} records)`);
