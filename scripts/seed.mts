/**
 * OPTIONAL demo accounts, for trying TaskFlow with history already in it. Creates five
 * clearly labelled accounts (see src/lib/demo-accounts.ts), each with its own projects,
 * tasks, habits, focus history and goal. Running it again recreates them from scratch.
 * It touches no other account, is never run automatically, and refuses remote databases.
 * Usage: npm run db:seed
 */
import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { createDb, databaseUrl, runMigrations, schema as s } from "../src/db";
import type { Command } from "../src/lib/commands";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "../src/lib/demo-accounts";
import { hashSecret } from "../src/lib/server/auth";
import { executeCommand } from "../src/lib/server/commands";

if (!databaseUrl().startsWith("file:")) {
  console.error("Seeding is only allowed on a local database.");
  process.exit(1);
}

type Due = number | { day: number; hour: number };
type OpenTask = { title: string; project?: number; priority?: number; due?: Due; status?: string; est?: number; label?: number; inbox?: boolean; checklist?: string[]; weekdays?: number[]; description?: string };
type Persona = {
  email: string;
  projects: { name: string; description: string; color: string; icon: string; deadline?: number }[];
  labels: [string, string];
  tasks: OpenTask[];
  history: string[];
  habits: { name: string; icon: string; color: string; weekly?: number; reminder?: string; rate: number }[];
  focusSessions: number;
  goal: { title: string; description: string; days: number; project: number; milestones: string[]; done: number };
};

const PERSONAS: Persona[] = [
  {
    email: "aisha@demo.taskflow.test",
    projects: [
      { name: "Database course", description: "Coursework and exam preparation.", color: "#60a5fa", icon: "graduation", deadline: 12 },
      { name: "Final year project", description: "Study planner app for the dissertation.", color: "#a78bfa", icon: "code", deadline: 40 },
      { name: "Part-time job", description: "Shifts at the campus café.", color: "#fb923c", icon: "coffee" },
    ],
    labels: ["exam", "reading"],
    tasks: [
      { title: "Finish database assignment", project: 0, priority: 3, due: { day: 1, hour: 18 }, est: 120, label: 0, description: "Normalisation and query plan sections remain." },
      { title: "Revise transactions chapter", project: 0, priority: 2, due: 3, est: 60, status: "in_progress", label: 0 },
      { title: "Book exam slot", project: 0, priority: 4, due: -1, est: 10 },
      { title: "Write literature review", project: 1, priority: 3, due: 6, est: 180, status: "in_progress", label: 1, checklist: ["Collect 10 papers", "Summarise themes", "Draft section"] },
      { title: "Meet supervisor", project: 1, priority: 2, due: { day: 2, hour: 14 }, est: 30 },
      { title: "Prototype the timetable screen", project: 1, priority: 2, due: 9, est: 90, status: "in_review" },
      { title: "Swap Saturday shift", project: 2, priority: 1, due: 0, est: 10 },
      { title: "Lecture notes review", priority: 1, due: { day: 0, hour: 19 }, est: 30, weekdays: [1, 3, 5] },
      { title: "Read chapter 4 of the textbook", inbox: true, label: 1 },
      { title: "Return library books", inbox: true, priority: 2 },
    ],
    history: ["Submit lab report", "Revise lecture slides", "Group project meeting", "Practice SQL queries", "Read research paper", "Pay phone bill", "Café shift", "Email tutor"],
    habits: [
      { name: "Study 2 hours", icon: "book", color: "#60a5fa", reminder: "18:00", rate: 0.75 },
      { name: "Sleep before midnight", icon: "bed", color: "#a78bfa", rate: 0.55 },
      { name: "Gym", icon: "dumbbell", color: "#fb923c", weekly: 3, rate: 0.4 },
    ],
    focusSessions: 30,
    goal: { title: "Graduate with first-class honours", description: "Strong exam results and a polished dissertation.", days: 160, project: 1, milestones: ["Pick a dissertation topic", "Finish literature review", "Build the prototype", "Write up and submit"], done: 1 },
  },
  {
    email: "ben@demo.taskflow.test",
    projects: [
      { name: "Mobile app 2.0", description: "Next major release of the customer app.", color: "#2dd4bf", icon: "rocket", deadline: 18 },
      { name: "Code reviews", description: "Reviews and team support.", color: "#60a5fa", icon: "code" },
      { name: "Home", description: "", color: "#fb923c", icon: "home" },
    ],
    labels: ["deep work", "bug"],
    tasks: [
      { title: "Fix crash on login screen", project: 0, priority: 4, due: -1, est: 60, label: 1 },
      { title: "Implement offline sync", project: 0, priority: 3, due: 4, est: 240, status: "in_progress", label: 0, checklist: ["Queue writes", "Retry on reconnect", "Conflict handling", "Tests"] },
      { title: "Release notes for 2.0", project: 0, priority: 2, due: 10, est: 45 },
      { title: "Review payments PR", project: 1, priority: 3, due: 0, est: 40, status: "in_review" },
      { title: "Mentor session with Priya", project: 1, priority: 2, due: { day: 1, hour: 15 }, est: 45 },
      { title: "Daily standup", priority: 1, due: { day: 0, hour: 9 }, est: 15, weekdays: [1, 2, 3, 4, 5] },
      { title: "Upgrade the build pipeline", project: 0, priority: 2, due: 7, est: 90, label: 0 },
      { title: "Fix the leaking kitchen tap", project: 2, priority: 2, due: 2, est: 30 },
      { title: "Try the new profiler", inbox: true },
      { title: "Book dentist appointment", inbox: true, priority: 1 },
    ],
    history: ["Merge feature branch", "Fix flaky test", "Write API docs", "Pair on search bug", "Update dependencies", "Deploy hotfix", "Groceries", "Refactor auth module"],
    habits: [
      { name: "Run 5 km", icon: "leaf", color: "#2dd4bf", weekly: 3, rate: 0.45 },
      { name: "No screens after 10pm", icon: "bed", color: "#a78bfa", rate: 0.5 },
      { name: "Read 20 minutes", icon: "book", color: "#60a5fa", reminder: "21:30", rate: 0.65 },
    ],
    focusSessions: 40,
    goal: { title: "Ship Mobile app 2.0", description: "Release to both stores with crash-free rate above 99.5%.", days: 30, project: 0, milestones: ["Feature freeze", "Beta with 50 users", "Fix top beta issues", "Store release"], done: 1 },
  },
  {
    email: "chloe@demo.taskflow.test",
    projects: [
      { name: "Bakery rebrand", description: "Logo, packaging and menu for Crumb & Co.", color: "#f472b6", icon: "palette", deadline: 9 },
      { name: "Portfolio refresh", description: "New case studies for the website.", color: "#a78bfa", icon: "star", deadline: 35 },
      { name: "Business admin", description: "Invoices, taxes and bookkeeping.", color: "#facc15", icon: "briefcase" },
    ],
    labels: ["client", "admin"],
    tasks: [
      { title: "Present logo concepts to Crumb & Co.", project: 0, priority: 4, due: { day: 1, hour: 11 }, est: 60, label: 0 },
      { title: "Packaging mock-ups", project: 0, priority: 3, due: 5, est: 180, status: "in_progress", label: 0, checklist: ["Box", "Bag", "Sticker", "Cup sleeve"] },
      { title: "Menu typography", project: 0, priority: 2, due: 7, est: 90, status: "in_review" },
      { title: "Send October invoice", project: 2, priority: 4, due: -2, est: 15, label: 1 },
      { title: "Quarterly tax estimate", project: 2, priority: 3, due: 6, est: 60, label: 1 },
      { title: "Write bakery case study", project: 1, priority: 2, due: 14, est: 120 },
      { title: "Update portfolio photos", project: 1, priority: 1, due: 20, est: 60 },
      { title: "Weekly client check-in", priority: 2, due: { day: 0, hour: 16 }, est: 30, weekdays: [5], label: 0 },
      { title: "Look into a new font licence", inbox: true },
      { title: "Reply to the agency enquiry", inbox: true, priority: 3 },
    ],
    history: ["Moodboard for cafe", "Logo revisions", "Send proposal", "Chase late payment", "Export brand guide", "Client call", "Sketching session", "Update rate card"],
    habits: [
      { name: "Sketch daily", icon: "pen", color: "#f472b6", reminder: "08:30", rate: 0.7 },
      { name: "Yoga", icon: "heart", color: "#a78bfa", weekly: 3, rate: 0.5 },
    ],
    focusSessions: 34,
    goal: { title: "Grow the studio to 4 retainer clients", description: "Steady monthly income from long-term clients.", days: 120, project: 1, milestones: ["Refresh portfolio", "Publish 3 case studies", "Pitch 10 businesses", "Sign 4 retainers"], done: 1 },
  },
  {
    email: "daniel@demo.taskflow.test",
    projects: [
      { name: "Q4 planning", description: "Roadmap and budget for next quarter.", color: "#fb923c", icon: "target", deadline: 14 },
      { name: "Hiring", description: "Two backend engineers.", color: "#60a5fa", icon: "briefcase", deadline: 30 },
      { name: "Team health", description: "1:1s, feedback and morale.", color: "#2dd4bf", icon: "heart" },
    ],
    labels: ["meeting", "decision"],
    tasks: [
      { title: "Draft Q4 roadmap", project: 0, priority: 4, due: 2, est: 180, status: "in_progress", label: 1, checklist: ["Gather team input", "Estimate effort", "Prioritise", "Share draft"] },
      { title: "Budget review with finance", project: 0, priority: 3, due: { day: 3, hour: 10 }, est: 60, label: 0 },
      { title: "Approve holiday requests", project: 2, priority: 3, due: -1, est: 15, label: 1 },
      { title: "Interview: backend candidate", project: 1, priority: 3, due: { day: 1, hour: 14 }, est: 60, label: 0 },
      { title: "Write job description", project: 1, priority: 2, due: 4, est: 45, status: "in_review" },
      { title: "1:1 with Sam", project: 2, priority: 2, due: { day: 0, hour: 15 }, est: 30, label: 0 },
      { title: "Weekly team meeting", priority: 2, due: { day: 0, hour: 11 }, est: 45, weekdays: [1], label: 0 },
      { title: "Performance review notes", project: 2, priority: 2, due: 8, est: 90 },
      { title: "Think about on-call rotation", inbox: true, label: 1 },
      { title: "Order team lunch", inbox: true, priority: 1 },
    ],
    history: ["1:1 with Priya", "Sprint retrospective", "Review hiring pipeline", "Approve expenses", "Stakeholder update", "Read candidate CVs", "Plan offsite", "Team lunch"],
    habits: [
      { name: "Inbox zero by 5pm", icon: "star", color: "#fb923c", reminder: "16:30", rate: 0.6 },
      { name: "Walk at lunch", icon: "leaf", color: "#2dd4bf", rate: 0.65 },
      { name: "Journal", icon: "pen", color: "#a78bfa", weekly: 4, rate: 0.5 },
    ],
    focusSessions: 20,
    goal: { title: "Grow the team to 8 engineers", description: "Hire well and keep the team healthy.", days: 90, project: 1, milestones: ["Approve headcount", "Publish roles", "Interview 15 candidates", "Two offers accepted"], done: 2 },
  },
  {
    email: "elena@demo.taskflow.test",
    projects: [
      { name: "Marathon training", description: "Spring city marathon, sub 4 hours.", color: "#a78bfa", icon: "dumbbell", deadline: 60 },
      { name: "Kitchen renovation", description: "New worktops, paint and lighting.", color: "#fb923c", icon: "home", deadline: 25 },
      { name: "Learn Spanish", description: "Conversational level by summer.", color: "#facc15", icon: "book" },
    ],
    labels: ["errand", "health"],
    tasks: [
      { title: "Long run: 24 km", project: 0, priority: 3, due: { day: 2, hour: 8 }, est: 150, label: 1 },
      { title: "Buy new running shoes", project: 0, priority: 2, due: 1, est: 60, label: 0 },
      { title: "Physio appointment", project: 0, priority: 3, due: { day: 4, hour: 17 }, est: 45, label: 1 },
      { title: "Get three quotes for worktops", project: 1, priority: 3, due: -2, est: 60 },
      { title: "Choose paint colours", project: 1, priority: 2, due: 5, est: 45, status: "in_progress", checklist: ["Order samples", "Test on wall", "Decide"] },
      { title: "Book electrician", project: 1, priority: 2, due: 3, est: 15, status: "in_review", label: 0 },
      { title: "Spanish lesson", project: 2, priority: 2, due: { day: 0, hour: 19 }, est: 60, weekdays: [2, 4] },
      { title: "Meal prep for the week", priority: 1, due: 0, est: 90, label: 1 },
      { title: "Find a running club", inbox: true },
      { title: "Return the parcel", inbox: true, priority: 2, label: 0 },
    ],
    history: ["Easy run 8 km", "Interval session", "Measure the kitchen", "Spanish homework", "Stretching routine", "Grocery shopping", "Clear out cupboards", "Hill repeats"],
    habits: [
      { name: "Stretch 10 minutes", icon: "heart", color: "#a78bfa", reminder: "07:30", rate: 0.8 },
      { name: "Drink 2 litres of water", icon: "droplet", color: "#60a5fa", rate: 0.7 },
      { name: "Duolingo", icon: "brain", color: "#facc15", rate: 0.85 },
      { name: "Strength training", icon: "dumbbell", color: "#fb923c", weekly: 2, rate: 0.45 },
    ],
    focusSessions: 16,
    goal: { title: "Run a marathon under 4 hours", description: "Spring city marathon.", days: 60, project: 0, milestones: ["Run 10 km without stopping", "Half marathon", "30 km long run", "Race day"], done: 2 },
  },
];

/** Small deterministic random generator, so each persona looks the same on every run. */
function random(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const id = () => randomUUID();
const dayOffset = (n: number, hour = 12) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  d.setHours(hour, 0, 0, 0);
  return d;
};
const iso = (n: number, hour = 12) => dayOffset(n, hour).toISOString();
const key = (n: number) => {
  const d = dayOffset(n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const allDay = (n: number) => `${key(n)}T00:00:00.000Z`;

function commandsFor(p: Persona, rand: () => number): Command[] {
  const cmds: Command[] = [];
  const projectIds = p.projects.map(() => id());
  p.projects.forEach((pr, i) =>
    cmds.push({ type: "project.create", data: { id: projectIds[i], name: pr.name, description: pr.description, color: pr.color, icon: pr.icon, deadline: pr.deadline ? key(pr.deadline) : null, createdAt: iso(-60) } }),
  );
  const labelIds = p.labels.map(() => id());
  p.labels.forEach((name, i) => cmds.push({ type: "label.create", data: { id: labelIds[i], name, color: i ? "#f472b6" : "#a78bfa" } }));

  const task = (title: string, extra: Record<string, unknown>, created = -7, taskId = id()): Command =>
    ({ type: "task.create", data: { id: taskId, title, createdAt: iso(created), position: Date.now() + rand() * 1000, ...extra } }) as Command;

  // Open tasks that focus sessions can be linked to.
  const focusable: string[] = [];
  for (const t of p.tasks) {
    const taskId = id();
    if (t.project !== undefined && t.status !== "done") focusable.push(taskId);
    const timed = typeof t.due === "object";
    const due = t.due === undefined ? null : typeof t.due === "number" ? allDay(t.due) : iso(t.due.day, t.due.hour);
    cmds.push(
      task(t.title, {
        projectId: t.project === undefined ? null : projectIds[t.project],
        priority: t.priority ?? 0,
        status: t.status ?? "todo",
        dueAt: due,
        startAt: t.weekdays && timed ? due : null,
        timed,
        estimateMinutes: t.est ?? null,
        inbox: !!t.inbox,
        description: t.description ?? "",
        labelIds: t.label === undefined ? [] : [labelIds[t.label]],
        checklist: (t.checklist ?? []).map((text, i) => ({ id: id(), text, done: i === 0 })),
        recurrence: t.weekdays ? { freq: "weekly", interval: 1, weekdays: t.weekdays } : null,
      },
      // Added over the last two weeks rather than all on one day.
      -1 - Math.floor(rand() * 14),
      taskId),
    );
  }

  // Backdated, completed history so analytics, streaks and trends have something to show.
  const count = 45 + Math.floor(rand() * 35);
  for (let i = 0; i < count; i++) {
    // The first few land on each of the last days, so the completion streak is visible.
    const back = i < 4 ? -(i + 1) : -Math.floor(rand() * 75) - 1;
    const est = [15, 30, 45, 60][i % 4];
    cmds.push(
      task(
        p.history[i % p.history.length],
        {
          projectId: [...projectIds, null][i % (projectIds.length + 1)],
          priority: Math.floor(rand() * 5),
          status: "done",
          completedAt: iso(back, 9 + (i % 9)),
          dueAt: i % 3 ? allDay(back + (i % 2)) : null,
          estimateMinutes: est,
          actualMinutes: Math.round(est * (0.8 + rand() * 0.7)),
        },
        back - 3,
      ),
    );
  }

  for (const h of p.habits) {
    const habitId = id();
    cmds.push({ type: "habit.create", data: { id: habitId, name: h.name, color: h.color, icon: h.icon, frequency: h.weekly ? "weekly" : "daily", weeklyTarget: h.weekly ?? 1, reminderTime: h.reminder ?? null, createdAt: iso(-50) } });
    for (let d = 1; d < 50; d++) {
      // A recent unbroken run gives each habit a visible streak.
      if (d < 4 || rand() < h.rate) cmds.push({ type: "habit.log", habitId, date: key(-d), done: true });
    }
  }

  for (let i = 0; i < p.focusSessions; i++) {
    const start = dayOffset(-Math.floor(rand() * 14), 9 + (i % 8));
    if (start.getTime() > Date.now()) continue;
    const minutes = rand() < 0.75 ? 25 : 50;
    cmds.push({
      type: "focus.create",
      data: { id: id(), taskId: rand() < 0.6 && focusable.length ? focusable[Math.floor(rand() * focusable.length)] : null, kind: minutes === 25 ? "pomodoro" : "custom", plannedSeconds: minutes * 60, actualSeconds: minutes * 60, completed: true, startedAt: start.toISOString(), endedAt: new Date(start.getTime() + minutes * 60000).toISOString() },
    });
  }

  const goalId = id();
  cmds.push({ type: "goal.create", data: { id: goalId, title: p.goal.title, description: p.goal.description, targetDate: key(p.goal.days), color: p.projects[p.goal.project].color, projectIds: [projectIds[p.goal.project]], createdAt: iso(-40) } });
  p.goal.milestones.forEach((title, position) =>
    cmds.push({ type: "milestone.create", data: { id: id(), goalId, title, position, doneAt: position < p.goal.done ? iso(-30 + position * 8) : null } }),
  );
  return cmds;
}

const holder = createDb(databaseUrl());
await runMigrations(holder);
const { db } = holder;
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const passwordHash = await hashSecret(DEMO_PASSWORD);

// Recreate from scratch; the earlier single demo account is replaced too.
await db.delete(s.users).where(inArray(s.users.email, [...DEMO_ACCOUNTS.map((a) => a.email), "demo@taskflow.test"]));

let seed = 1;
for (const account of DEMO_ACCOUNTS) {
  const persona = PERSONAS.find((p) => p.email === account.email)!;
  const userId = randomUUID();
  await db.insert(s.users).values({
    id: userId,
    email: account.email,
    name: account.name,
    passwordHash,
    recoveryHash: await hashSecret(randomUUID()),
    settings: { timezone, onboardingDismissed: true },
  });
  const cmds = commandsFor(persona, random(seed++ * 7919));
  await db.transaction(async (tx) => {
    for (const c of cmds) await executeCommand(tx, userId, c);
  });
  console.log(`  ${account.name.padEnd(14)} ${account.email.padEnd(28)} ${cmds.length} records`);
}
holder.client.close();
console.log(`\n${DEMO_ACCOUNTS.length} demo accounts ready. Password for all: ${DEMO_PASSWORD}`);
