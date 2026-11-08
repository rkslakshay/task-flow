import { bestHour, focusStats, overdueTasks, productivityStreak, qualityStats, weeklyTrend } from "./analytics";
import { addDaysKey, dayKey, dueDay, formatDue, formatMinutes, lastNDays } from "./dates";
import { habitDueToday, habitStats } from "./habits";
import { parseTask, type ParsedTask } from "./parser";
import { forecast, formatSlot, openTasks, planDay, scoreTask } from "./planner";
import { priorityMeta, type AppData, type Task } from "./types";

/**
 * The assistant is a local rule engine: it matches intents with regular expressions
 * and answers from the user's data. No model and no network call is ever involved.
 */

export type AssistantAction =
  | { kind: "create-task"; label: string; parsed: ParsedTask }
  | { kind: "create-goal"; label: string; title: string; milestones: string[] }
  | { kind: "create-tasks"; label: string; titles: string[] }
  | { kind: "set-priority"; label: string; taskId: string; priority: number }
  | { kind: "navigate"; label: string; href: string }
  | { kind: "open-task"; label: string; taskId: string };

export type AssistantReply = { text: string; bullets?: string[]; actions?: AssistantAction[] };

const TEMPLATES: { match: RegExp; name: string; steps: string[] }[] = [
  { match: /\b(learn|study|master|course|exam|certif\w*|language)\b/i, name: "learning", steps: ["Define what \"good enough\" looks like", "Gather resources and pick one primary path", "Set a weekly study schedule", "Finish the fundamentals", "Build or practise on something real", "Test yourself and review weak spots", "Teach or explain it to confirm understanding"] },
  { match: /\b(launch|ship|release|startup|app|website|product|mvp|build)\b/i, name: "launch", steps: ["Write down the problem and who it is for", "List the must-have scope; cut the rest", "Build a first working version", "Get feedback from five real people", "Fix the top issues from feedback", "Prepare launch materials", "Launch and measure the first results"] },
  { match: /\b(fit|fitness|run|marathon|weight|gym|health|workout|sleep)\b/i, name: "health", steps: ["Record your starting baseline", "Choose a realistic weekly routine", "Complete the first two consistent weeks", "Review progress and adjust the plan", "Reach the halfway target", "Hold the routine through one difficult week", "Hit the final target and plan maintenance"] },
  { match: /\b(write|book|novel|essay|thesis|blog|article|paper|report)\b/i, name: "writing", steps: ["Define the audience and core message", "Research and collect notes", "Draft an outline", "Write the first rough draft", "Edit for structure", "Get a second opinion", "Polish and publish"] },
  { match: /\b(save|budget|money|debt|invest\w*|financ\w*)\b/i, name: "finance", steps: ["Add up where things stand today", "Set a specific target and date", "Draw up a monthly budget", "Automate the regular contribution", "Review progress monthly", "Reach the halfway mark", "Reach the target and set the next one"] },
  { match: /\b(event|wedding|trip|travel|move|moving|party|conference|vacation)\b/i, name: "event", steps: ["Fix the date and budget", "List everyone and everything involved", "Make the big bookings", "Sort out the logistics", "Send confirmations", "Do a final check one week before", "Run it, then follow up"] },
];

const GENERIC_STEPS = ["Define what done looks like", "List what you need to get started", "Do the smallest useful first step", "Reach the halfway checkpoint", "Review and adjust course", "Finish the remaining work", "Wrap up and capture what you learned"];

export function breakdownGoal(goal: string) {
  const t = TEMPLATES.find((x) => x.match.test(goal));
  return { template: t?.name ?? "general", steps: t?.steps ?? GENERIC_STEPS };
}

/** Suggests a priority from wording and deadline, with the reasons shown to the user. */
export function suggestPriority(task: Pick<Task, "title" | "description" | "dueAt" | "timed" | "status">, today: string): { priority: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  const text = `${task.title} ${task.description}`;
  if (/\b(urgent|asap|critical|emergency|immediately|blocker)\b/i.test(text)) {
    score += 3;
    reasons.push("urgent wording");
  } else if (/\b(deadline|submit|exam|interview|invoice|tax|payment|client|assignment|presentation|renew)\b/i.test(text)) {
    score += 2;
    reasons.push("sounds deadline-driven");
  }
  if (/\b(maybe|someday|eventually|idea|consider|nice to have)\b/i.test(text)) {
    score -= 2;
    reasons.push("sounds optional");
  }
  const due = dueDay(task);
  if (due) {
    const days = Math.round((Date.parse(due + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86400000);
    if (days < 0) {
      score += 3;
      reasons.push("already overdue");
    } else if (days <= 1) {
      score += 2;
      reasons.push("due very soon");
    } else if (days <= 3) {
      score += 1;
      reasons.push("due within 3 days");
    }
  }
  const priority = score >= 4 ? 4 : score >= 3 ? 3 : score >= 2 ? 2 : score >= 1 ? 1 : 0;
  return { priority, reasons };
}

export function weeklySummary(d: AppData, today: string): AssistantReply {
  const days = new Set(lastNDays(7, today));
  const tasks = d.tasks.filter((t) => !t.parentId);
  const done = tasks.filter((t) => t.completedAt && days.has(dayKey(t.completedAt)));
  const created = tasks.filter((t) => days.has(dayKey(t.createdAt)));
  const focus = focusStats(d.focusSessions, today);
  const streak = productivityStreak(d.tasks, today);
  const overdue = overdueTasks(d.tasks);
  const trend = weeklyTrend(d.tasks, today, d.user.settings.weekStart, 2);
  const quality = qualityStats(d.tasks);
  const best = bestHour(d.tasks);
  const bullets = [
    `Completed ${done.length} task${done.length === 1 ? "" : "s"} and added ${created.length} in the last 7 days.`,
    `Focused for ${formatMinutes(focus.weekMinutes)} this week (${formatMinutes(focus.todayMinutes)} today).`,
    streak.current ? `You are on a ${streak.current}-day completion streak (best: ${streak.longest}).` : "No active completion streak yet: finishing one task today starts it.",
  ];
  if (trend[1] && trend[0] && (trend[0].completed || trend[1].completed)) {
    const change = trend[1].completed - trend[0].completed;
    bullets.push(change === 0 ? "Same output as last calendar week so far." : `${Math.abs(change)} ${change > 0 ? "more" : "fewer"} completed than last calendar week so far.`);
  }
  if (overdue.length) bullets.push(`${overdue.length} task${overdue.length === 1 ? " is" : "s are"} overdue.`);
  if (quality.onTimeRate !== null) bullets.push(`${quality.onTimeRate}% of dated tasks were finished on time.`);
  if (quality.estimateRatio !== null && quality.estimateSamples >= 3) bullets.push(`Tasks take ${quality.estimateRatio.toFixed(1)}x your estimate on average.`);
  if (best !== null) bullets.push(`You finish the most tasks around ${formatSlot(best * 60)}.`);
  const dueHabits = d.habits.filter((h) => habitDueToday(h, d.habitLogs, today, d.user.settings.weekStart));
  if (dueHabits.length) bullets.push(`Still open today: ${dueHabits.map((h) => h.name).join(", ")}.`);
  return { text: "Here is your productivity summary.", bullets, actions: [{ kind: "navigate", label: "Open analytics", href: "/analytics" }] };
}

function planReply(d: AppData, today: string, day: string): AssistantReply {
  const plan = planDay({ tasks: d.tasks, day, settings: d.user.settings, todayKey: today });
  if (!plan.slots.length && !plan.unplanned.length) {
    return { text: `Nothing needs doing ${day === today ? "today" : "that day"}. Add a task or pull something from your backlog.`, actions: [{ kind: "navigate", label: "Open tasks", href: "/tasks" }] };
  }
  const bullets = plan.slots.slice(0, 8).map((s) => `${formatSlot(s.startMin)} - ${s.title}${s.reasons[0] ? ` (${s.reasons[0].toLowerCase()})` : ""}`);
  let text = `Suggested order for ${day === today ? "today" : "that day"}, ${formatMinutes(plan.plannedMinutes + plan.fixedMinutes)} of work.`;
  if (plan.afterHours) text = "Today's working hours are over. Ask me to plan tomorrow, or extend your hours in Settings.";
  if (plan.overloaded) text += ` That day is overloaded by about ${formatMinutes(plan.overloadMinutes)}, so some due work will not fit.`;
  return { text, bullets, actions: [{ kind: "navigate", label: "Review in Day Planner", href: "/planner" }] };
}

function nextReply(d: AppData, today: string): AssistantReply {
  const ranked = openTasks(d.tasks)
    .map((t) => scoreTask(t, today, d.user.settings))
    .sort((a, b) => b.score - a.score);
  if (!ranked.length) return { text: "Your list is clear. Capture something new or take the win." };
  const top = ranked[0];
  return {
    text: `Start with "${top.task.title}".`,
    bullets: top.reasons.length ? top.reasons : ["It is the best fit from your open tasks."],
    actions: [{ kind: "open-task", label: "Open task", taskId: top.task.id }, { kind: "navigate", label: "Start a focus session", href: "/focus" }],
  };
}

function overloadReply(d: AppData, today: string): AssistantReply {
  const days = forecast(d.tasks, today, 7, d.user.settings);
  const heavy = days.filter((x) => x.overloaded);
  if (!heavy.length) return { text: `No overloaded days in the next week. Your daily capacity is ${formatMinutes(d.user.settings.dayCapacityMinutes)}.` };
  return {
    text: `${heavy.length} of the next 7 days ${heavy.length === 1 ? "is" : "are"} over your ${formatMinutes(d.user.settings.dayCapacityMinutes)} capacity.`,
    bullets: heavy.map((x) => `${x.day}: ${formatMinutes(x.minutes)} across ${x.count} task${x.count === 1 ? "" : "s"}`),
    actions: [{ kind: "navigate", label: "Rebalance in Day Planner", href: "/planner" }],
  };
}

function overdueReply(d: AppData): AssistantReply {
  const list = overdueTasks(d.tasks).sort((a, b) => b.priority - a.priority);
  if (!list.length) return { text: "Nothing is overdue. Nicely done." };
  return {
    text: `${list.length} overdue task${list.length === 1 ? "" : "s"}, most important first.`,
    bullets: list.slice(0, 8).map((t) => `${t.title} (${formatDue(t)}, ${priorityMeta(t.priority).label.toLowerCase()} priority)`),
    actions: [{ kind: "navigate", label: "Review in Day Planner", href: "/planner" }],
  };
}

function priorityReply(d: AppData, today: string): AssistantReply {
  const changes = openTasks(d.tasks)
    .map((t) => ({ t, s: suggestPriority(t, today) }))
    .filter((x) => x.s.priority > x.t.priority)
    .sort((a, b) => b.s.priority - a.s.priority)
    .slice(0, 5);
  if (!changes.length) return { text: "Your priorities already match your deadlines and wording. No changes to suggest." };
  return {
    text: "These tasks look under-prioritised. Nothing changes unless you apply it.",
    bullets: changes.map((c) => `${c.t.title}: ${priorityMeta(c.t.priority).label} to ${priorityMeta(c.s.priority).label} (${c.s.reasons.join(", ")})`),
    actions: changes.map((c) => ({ kind: "set-priority" as const, label: `Set "${c.t.title.slice(0, 24)}" to ${priorityMeta(c.s.priority).label}`, taskId: c.t.id, priority: c.s.priority })),
  };
}

function habitReply(d: AppData, today: string): AssistantReply {
  const ws = d.user.settings.weekStart;
  const active = d.habits.filter((h) => !h.archivedAt);
  if (!active.length) return { text: "You have no habits yet.", actions: [{ kind: "navigate", label: "Create a habit", href: "/habits" }] };
  return {
    text: "Your habits right now:",
    bullets: active.map((h) => {
      const s = habitStats(h, d.habitLogs, today, ws);
      return `${h.name}: ${s.current} ${s.unit} streak, ${Math.round(s.consistency * 100)}% consistent${habitDueToday(h, d.habitLogs, today, ws) ? ", still open today" : ""}`;
    }),
  };
}

export const SUGGESTIONS = ["What should I do next?", "Plan my day", "Summarize my week", "Am I overloaded?", "What's overdue?", "Suggest priorities", "How are my habits?", "Break down: learn Spanish in 6 months", "Add call the bank tomorrow at 10am"];

export function respond(input: string, d: AppData, today: string): AssistantReply {
  const q = input.trim();
  if (!q) return help();

  const breakdown = /^(?:break\s*down|breakdown|plan out|goal|milestones? for|steps? (?:to|for))[\s:]+(.+)$/i.exec(q);
  if (breakdown) {
    const goal = breakdown[1].trim();
    const { template, steps } = breakdownGoal(goal);
    return {
      text: `A ${template === "general" ? "general" : template} plan for "${goal}".`,
      bullets: steps,
      actions: [
        { kind: "create-goal", label: "Create goal with milestones", title: goal, milestones: steps },
        { kind: "create-tasks", label: "Add steps as tasks", titles: steps },
      ],
    };
  }

  const add = /^(?:add|create|new task|remind me to|task)[\s:]+(.+)$/i.exec(q);
  if (add) {
    const parsed = parseTask(add[1]);
    const details = [
      parsed.dueAt ? `Due ${formatDue({ dueAt: parsed.dueAt, timed: parsed.timed })}` : "No date",
      parsed.priority !== null ? `${priorityMeta(parsed.priority).label} priority` : null,
      parsed.estimateMinutes ? `Estimated ${formatMinutes(parsed.estimateMinutes)}` : null,
      parsed.recurrence ? "Repeats" : null,
      parsed.projectName ? `Project: ${parsed.projectName}` : null,
    ].filter((x): x is string => Boolean(x));
    return { text: `Here is what I understood: "${parsed.title}".`, bullets: details, actions: [{ kind: "create-task", label: "Add this task", parsed }] };
  }

  if (/overload|too much|capacity|workload|busy|schedule look/i.test(q)) return overloadReply(d, today);
  if (/overdue|late|behind|missed/i.test(q)) return overdueReply(d);
  if (/priorit/i.test(q)) return priorityReply(d, today);
  if (/habit|streak/i.test(q)) return habitReply(d, today);
  if (/summar|review|how (?:am i|did i|was)|progress|stats|report|recap/i.test(q)) return weeklySummary(d, today);
  if (/tomorrow/i.test(q) && /plan|schedule|do/i.test(q)) return planReply(d, today, addDaysKey(today, 1));
  if (/plan|schedule|today|my day/i.test(q)) return planReply(d, today, today);
  if (/next|start|first|focus|work on|what should/i.test(q)) return nextReply(d, today);
  if (/^(hi|hello|hey|help|\?)/i.test(q)) return help();
  return {
    text: "I work from fixed rules rather than free conversation, and I did not recognise that. Here is what I can do:",
    bullets: SUGGESTIONS.slice(0, 7),
  };
}

function help(): AssistantReply {
  return {
    text: "I run entirely on this device using your own data. Try asking me:",
    bullets: SUGGESTIONS,
  };
}
