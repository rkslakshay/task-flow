/* eslint-disable @typescript-eslint/no-unused-expressions -- `a || b || c` chains here deliberately stop at the first phrase that matches */
import { addDaysKey, allDayIso, dayKey, fromKey, isoAt, now as zonedNow } from "./dates";
import type { Priority, Recurrence } from "./types";

/**
 * Deterministic natural-language task parser. It takes phrases out of the input
 * one at a time (priority, recurrence, time, date, duration, tags); what remains
 * becomes the title. No network, no model, same input always gives same output.
 */

export type ParsedToken = { kind: "date" | "time" | "priority" | "duration" | "recurrence" | "project" | "label" | "reminder"; text: string };

export type ParsedTask = {
  title: string;
  dueAt: string | null;
  timed: boolean;
  priority: Priority | null;
  estimateMinutes: number | null;
  recurrence: Recurrence | null;
  reminderMinutes: number | null;
  projectName: string | null;
  labelNames: string[];
  tokens: ParsedToken[];
};

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const WD = "(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:s|nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MON = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const NUM = "(\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten)";
const toNum = (s: string) => NUMBER_WORDS[s.toLowerCase()] ?? Number(s);
const wdIndex = (s: string) => WEEKDAYS.findIndex((w) => w.startsWith(s.toLowerCase().slice(0, 3)));

type Ctx = { rest: string; tokens: ParsedToken[] };

/** Runs `re` against the remaining text and removes the match when `fn` accepts it. */
function take(ctx: Ctx, kind: ParsedToken["kind"], re: RegExp, fn: (m: RegExpExecArray) => boolean | void): boolean {
  const m = re.exec(ctx.rest);
  if (!m) return false;
  if (fn(m) === false) return false;
  ctx.tokens.push({ kind, text: m[0].trim().replace(/^[,\s]+|[,\s]+$/g, "") });
  ctx.rest = (ctx.rest.slice(0, m.index) + " " + ctx.rest.slice(m.index + m[0].length)).replace(/\s+/g, " ");
  return true;
}

function nextWeekday(todayK: string, target: number, forceNextWeek: boolean) {
  const dow = new Date(todayK + "T00:00:00Z").getUTCDay();
  let delta = (target - dow + 7) % 7;
  if (delta === 0) delta = 7;
  if (forceNextWeek) {
    // "next friday" means the Friday of next week, not the coming one.
    const toSunday = (7 - dow) % 7 || 7;
    if (delta <= toSunday) delta += 7;
  }
  return addDaysKey(todayK, delta);
}

export function parseTask(input: string, refNow: Date = zonedNow()): ParsedTask {
  const ctx: Ctx = { rest: ` ${input.trim()} `, tokens: [] };
  const today = dayKey(refNow);

  let priority: Priority | null = null;
  let recurrence: Recurrence | null = null;
  let estimateMinutes: number | null = null;
  let reminderMinutes: number | null = null;
  let projectName: string | null = null;
  const labelNames: string[] = [];
  let date: string | null = null;
  let hour: number | null = null;
  let minute = 0;

  // Tags
  take(ctx, "project", /(?:^|\s)#([\p{L}\p{N}_-]+)(?=\s|$|[,.])/u, (m) => {
    projectName = m[1].replace(/[_-]/g, " ");
  });
  while (take(ctx, "label", /(?:^|\s)@([\p{L}\p{N}_-]+)(?=\s|$|[,.])/u, (m) => void labelNames.push(m[1]))) {
    /* keep taking */
  }

  // Priority
  const setP = (p: Priority) => () => {
    priority = p;
  };
  take(ctx, "priority", /[\s,]+(?:with\s+)?(?:urgent|critical)(?:\s+priority)?(?=[\s,.!]|$)/i, setP(4)) ||
    take(ctx, "priority", /[\s,]+(?:p1|!!!)(?=[\s,.]|$)/i, setP(4)) ||
    take(ctx, "priority", /[\s,]+(?:with\s+)?(?:high|hi)[\s-]+(?:priority|prio|pri)(?=[\s,.!]|$)/i, setP(3)) ||
    take(ctx, "priority", /[\s,]+(?:p2|!!|asap|important)(?=[\s,.]|$)/i, setP(3)) ||
    take(ctx, "priority", /[\s,]+(?:with\s+)?(?:medium|med|normal)[\s-]+(?:priority|prio|pri)(?=[\s,.!]|$)/i, setP(2)) ||
    take(ctx, "priority", /[\s,]+(?:p3|!)(?=[\s,.]|$)/i, setP(2)) ||
    take(ctx, "priority", /[\s,]+(?:with\s+)?low[\s-]+(?:priority|prio|pri)(?=[\s,.!]|$)/i, setP(1)) ||
    take(ctx, "priority", /[\s,]+p4(?=[\s,.]|$)/i, setP(1));

  // Reminder, before durations so "30 minutes before" is not read as an estimate
  take(ctx, "reminder", new RegExp(`[\\s,]+remind(?:\\s+me)?\\s+${NUM}\\s*(m|min|mins|minutes?|h|hrs?|hours?|d|days?)\\s+(?:before|early|earlier)(?=[\\s,.]|$)`, "i"), (m) => {
    const u = m[2].toLowerCase();
    reminderMinutes = toNum(m[1]) * (u.startsWith("h") ? 60 : u.startsWith("d") ? 1440 : 1);
  });

  // Recurrence
  const rec = (r: Recurrence) => {
    recurrence = r;
  };
  take(ctx, "recurrence", /[\s,]+every\s+weekday(?=[\s,.]|$)/i, () => rec({ freq: "weekly", interval: 1, weekdays: [1, 2, 3, 4, 5] })) ||
    take(ctx, "recurrence", new RegExp(`[\\s,]+every\\s+${WD}(?:\\s*(?:,|and)\\s*${WD})?(?=[\\s,.]|$)`, "i"), (m) => {
      const days = [m[1], m[2]].filter(Boolean).map(wdIndex);
      rec({ freq: "weekly", interval: 1, weekdays: days });
    }) ||
    take(ctx, "recurrence", new RegExp(`[\\s,]+every\\s+${NUM}\\s+(day|week|month|year)s?(?=[\\s,.]|$)`, "i"), (m) => {
      const u = m[2].toLowerCase();
      rec({ freq: u === "day" ? "daily" : u === "week" ? "weekly" : u === "month" ? "monthly" : "yearly", interval: toNum(m[1]) });
    }) ||
    take(ctx, "recurrence", /[\s,]+every\s+(day|week|month|year)(?=[\s,.]|$)/i, (m) => {
      const u = m[1].toLowerCase();
      rec({ freq: u === "day" ? "daily" : u === "week" ? "weekly" : u === "month" ? "monthly" : "yearly", interval: 1 });
    }) ||
    take(ctx, "recurrence", /[\s,]+(daily|weekly|monthly|yearly|annually)(?=[\s,.]|$)/i, (m) => {
      const u = m[1].toLowerCase();
      rec({ freq: u === "annually" ? "yearly" : (u as Recurrence["freq"]), interval: 1 });
    });

  // Duration
  take(ctx, "duration", new RegExp(`[\\s,]+(?:for|takes?|~)\\s*${NUM}\\s*(?:(h|hrs?|hours?)(?:\\s*(?:and\\s*)?(\\d+)\\s*(?:m|mins?|minutes?))?|(m|mins?|minutes?))(?=[\\s,.]|$)`, "i"), (m) => {
    estimateMinutes = m[2] ? toNum(m[1]) * 60 + (m[3] ? Number(m[3]) : 0) : toNum(m[1]);
  }) ||
    take(ctx, "duration", /[\s,]+(?:for\s+)?(half an hour)(?=[\s,.]|$)/i, () => {
      estimateMinutes = 30;
    }) ||
    take(ctx, "duration", /[\s,]+~?(\d+)\s*(?:mins?|minutes?)(?=[\s,.]|$)/i, (m) => {
      estimateMinutes = Number(m[1]);
    });

  // Time. Explicit am/pm or 24h first; bare "at 6" guesses the next sensible hour.
  const setTime = (h: number, min = 0) => {
    hour = h;
    minute = min;
  };
  const hit =
    take(ctx, "time", /[\s,]+(?:at|by|@)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?=[\s,.]|$)/i, (m) => {
      const h = Number(m[1]);
      if (h < 1 || h > 12 || (m[2] && Number(m[2]) > 59)) return false;
      const pm = m[3].toLowerCase().startsWith("p");
      setTime((h % 12) + (pm ? 12 : 0), m[2] ? Number(m[2]) : 0);
    }) ||
    take(ctx, "time", /[\s,]+(?:at|by)?\s*([01]?\d|2[0-3]):([0-5]\d)(?=[\s,.]|$)/i, (m) => setTime(Number(m[1]), Number(m[2]))) ||
    take(ctx, "time", /[\s,]+(?:at|by)\s+noon(?=[\s,.]|$)|[\s,]+noon(?=[\s,.]|$)/i, () => setTime(12)) ||
    take(ctx, "time", /[\s,]+(?:at\s+)?midnight(?=[\s,.]|$)/i, () => setTime(23, 59)) ||
    take(ctx, "time", /[\s,]+(?:in the |this )?morning(?=[\s,.]|$)/i, () => setTime(9)) ||
    take(ctx, "time", /[\s,]+(?:in the |this )?afternoon(?=[\s,.]|$)/i, () => setTime(14)) ||
    take(ctx, "time", /[\s,]+(?:in the |this )?evening(?=[\s,.]|$)/i, () => setTime(18)) ||
    // A bare "at 3" counts only at the end or next to a date word, so "look at 3 options" stays a title.
    take(ctx, "time", /[\s,]+at\s+(\d{1,2})(?=\s*$|[,.]|\s+(?:today|tomorrow|tmrw|tonight|on|next|this|by|due|mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b)/i, (m) => {
      const h = Number(m[1]);
      if (h > 23) return false;
      // Without am/pm, small numbers are almost always afternoon: "at 6" = 6 PM.
      setTime(h >= 1 && h <= 7 ? h + 12 : h);
    });
  void hit;

  // Date
  const setDate = (k: string) => {
    date = k;
  };
  take(ctx, "date", /[\s,]+(?:on\s+|due\s+|by\s+)?(?:the\s+)?day after tomorrow(?=[\s,.]|$)/i, () => setDate(addDaysKey(today, 2))) ||
    take(ctx, "date", /[\s,]+(?:due\s+|by\s+)?(?:tomorrow|tmrw|tmr)(?=[\s,.]|$)/i, () => setDate(addDaysKey(today, 1))) ||
    take(ctx, "date", /[\s,]+tonight(?=[\s,.]|$)/i, () => {
      setDate(today);
      if (hour === null) setTime(20);
    }) ||
    take(ctx, "date", /[\s,]+(?:due\s+|by\s+)?today(?=[\s,.]|$)/i, () => setDate(today)) ||
    take(ctx, "date", /[\s,]+(?:on\s+|due\s+|by\s+)?(\d{4})-(\d{2})-(\d{2})(?=[\s,.]|$)/, (m) => {
      if (Number.isNaN(Date.parse(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`))) return false;
      setDate(`${m[1]}-${m[2]}-${m[3]}`);
    }) ||
    take(ctx, "date", new RegExp(`[\\s,]+in\\s+${NUM}\\s+(day|week|month)s?(?=[\\s,.]|$)`, "i"), (m) => {
      const n = toNum(m[1]);
      const u = m[2].toLowerCase();
      if (u === "month") {
        const d = new Date(today + "T00:00:00Z");
        d.setUTCMonth(d.getUTCMonth() + n);
        setDate(d.toISOString().slice(0, 10));
      } else setDate(addDaysKey(today, u === "week" ? n * 7 : n));
    }) ||
    take(ctx, "date", /[\s,]+(?:by\s+)?(?:the\s+)?(?:end of (?:the )?week|this weekend)(?=[\s,.]|$)/i, () => {
      const dow = new Date(today + "T00:00:00Z").getUTCDay();
      setDate(addDaysKey(today, (6 - dow + 7) % 7 || 7));
    }) ||
    take(ctx, "date", /[\s,]+(?:by\s+)?(?:the\s+)?end of (?:the )?month(?=[\s,.]|$)/i, () => {
      const d = new Date(today + "T00:00:00Z");
      setDate(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10));
    }) ||
    take(ctx, "date", /[\s,]+next week(?=[\s,.]|$)/i, () => setDate(nextWeekday(today, 1, false))) ||
    take(ctx, "date", /[\s,]+next month(?=[\s,.]|$)/i, () => {
      const d = new Date(today + "T00:00:00Z");
      setDate(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10));
    }) ||
    take(ctx, "date", new RegExp(`[\\s,]+next\\s+${WD}(?=[\\s,.]|$)`, "i"), (m) => setDate(nextWeekday(today, wdIndex(m[1]), true))) ||
    take(ctx, "date", new RegExp(`[\\s,]+(?:on\\s+|due\\s+|by\\s+|this\\s+)${WD}(?=[\\s,.]|$)`, "i"), (m) => setDate(nextWeekday(today, wdIndex(m[1]), false))) ||
    take(ctx, "date", new RegExp(`[\\s,]+(?:on\\s+|due\\s+|by\\s+)?${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(\\d{4}))?(?=[\\s,.]|$)`, "i"), (m) => {
      const k = resolveMonthDay(today, MONTHS.indexOf(m[1].toLowerCase().slice(0, 3)), Number(m[2]), m[3]);
      if (!k) return false;
      setDate(k);
    }) ||
    take(ctx, "date", new RegExp(`[\\s,]+(?:on\\s+|due\\s+|by\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON}\\.?(?:,?\\s*(\\d{4}))?(?=[\\s,.]|$)`, "i"), (m) => {
      const k = resolveMonthDay(today, MONTHS.indexOf(m[2].toLowerCase().slice(0, 3)), Number(m[1]), m[3]);
      if (!k) return false;
      setDate(k);
    }) ||
    take(ctx, "date", new RegExp(`[\\s,]+${WD}(?=[\\s,.]|$)`, "i"), (m) => {
      // Bare 3-letter abbreviations such as "sat" or "wed" are ordinary words; need the full name.
      if (m[1].length < 6 && !/^(mon|tue|fri)/i.test(m[1])) return false;
      if (m[1].length <= 3) return false;
      setDate(nextWeekday(today, wdIndex(m[1]), false));
    });

  // First occurrence of a weekday recurrence with no explicit date.
  const r = recurrence as Recurrence | null;
  if (!date && r?.weekdays?.length) {
    const dow = new Date(today + "T00:00:00Z").getUTCDay();
    const deltas = r.weekdays.map((w) => (w - dow + 7) % 7);
    setDate(addDaysKey(today, Math.min(...deltas)));
  }
  if (!date && r) setDate(today);

  let dueAt: string | null = null;
  let timed = false;
  if (hour !== null) {
    let k = date ?? today;
    // A bare time already passed today means the next occurrence of that time.
    if (!date && fromKey(k, hour, minute).getTime() <= refNow.getTime()) k = addDaysKey(k, 1);
    dueAt = isoAt(k, hour, minute);
    timed = true;
  } else if (date) {
    dueAt = allDayIso(date);
  }

  const title = ctx.rest
    .replace(/\s+/g, " ")
    .replace(/\s+([,.!?;])/g, "$1")
    .trim()
    .replace(/^[,;:\s-]+/, "")
    .replace(/(?:[,;:\s-]|\s(?:by|on|at|due|and|with))+$/i, "")
    .replace(/[.,;]+$/, "")
    .trim();

  return { title, dueAt, timed, priority, estimateMinutes, recurrence, reminderMinutes, projectName, labelNames, tokens: ctx.tokens };
}

function resolveMonthDay(today: string, month: number, day: number, year?: string): string | null {
  if (day < 1 || day > 31) return null;
  const build = (y: number) => {
    const d = new Date(Date.UTC(y, month, day));
    return d.getUTCMonth() === month ? d.toISOString().slice(0, 10) : null;
  };
  const y = Number(today.slice(0, 4));
  if (year) return build(Number(year));
  const k = build(y);
  if (!k) return null;
  return k < today ? build(y + 1) : k;
}
