import { beforeEach, describe, expect, it } from "vitest";
import { TZDate } from "@date-fns/tz";
import { setZone } from "@/lib/dates";
import { parseTask } from "@/lib/parser";

// Saturday 7 November 2026, 10:00 in New York
const ZONE = "America/New_York";
const NOW = new TZDate(2026, 10, 7, 10, 0, 0, 0, ZONE);
const parse = (s: string) => parseTask(s, NOW);
const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(new TZDate(y, m - 1, d, h, min, 0, 0, ZONE).getTime()).toISOString();

beforeEach(() => setZone(ZONE));

describe("parseTask", () => {
  it("handles the example from the brief", () => {
    const p = parse("Finish database assignment tomorrow at 6 PM, high priority.");
    expect(p.title).toBe("Finish database assignment");
    expect(p.priority).toBe(3);
    expect(p.timed).toBe(true);
    expect(p.dueAt).toBe(local(2026, 11, 8, 18));
  });

  it("leaves a plain task untouched", () => {
    const p = parse("Water the plants");
    expect(p).toMatchObject({ title: "Water the plants", dueAt: null, priority: null, estimateMinutes: null, recurrence: null });
  });

  it("does not read ordinary words as dates or priorities", () => {
    expect(parse("Sat down with the team").dueAt).toBeNull();
    expect(parse("Read about may flowers").dueAt).toBeNull();
    expect(parse("Fix high priority queue bug").title).toContain("Fix");
    expect(parse("Look at 3 options").dueAt).toBeNull();
  });

  it.each([
    ["Call mum today", "2026-11-07"],
    ["Call mum tomorrow", "2026-11-08"],
    ["Call mum day after tomorrow", "2026-11-09"],
    ["Call mum on friday", "2026-11-13"],
    ["Call mum monday", "2026-11-09"],
    ["Call mum next monday", "2026-11-09"],
    ["Call mum next friday", "2026-11-13"],
    ["Call mum in 3 days", "2026-11-10"],
    ["Call mum in two weeks", "2026-11-21"],
    ["Call mum dec 25", "2026-12-25"],
    ["Call mum 25 December", "2026-12-25"],
    ["Call mum jan 3", "2027-01-03"],
    ["Call mum 2027-02-14", "2027-02-14"],
    ["Call mum end of month", "2026-11-30"],
    ["Call mum next week", "2026-11-09"],
  ])("resolves %s", (input, day) => {
    const p = parse(input);
    expect(p.title).toBe("Call mum");
    expect(p.timed).toBe(false);
    expect(p.dueAt).toBe(`${day}T00:00:00.000Z`);
  });

  it("rejects impossible dates", () => {
    expect(parse("Pay feb 31").dueAt).toBeNull();
  });

  it.each([
    ["Meet Sam tomorrow at 6pm", 18, 0],
    ["Meet Sam tomorrow at 6:30 PM", 18, 30],
    ["Meet Sam tomorrow at 18:45", 18, 45],
    ["Meet Sam tomorrow at 12am", 0, 0],
    ["Meet Sam tomorrow at noon", 12, 0],
    ["Meet Sam tomorrow morning", 9, 0],
    ["Meet Sam tomorrow evening", 18, 0],
    ["Meet Sam tomorrow at 6", 18, 0],
    ["Meet Sam tomorrow at 9", 9, 0],
  ])("reads the time in %s", (input, h, m) => {
    const p = parse(input);
    expect(p.title).toBe("Meet Sam");
    expect(p.dueAt).toBe(local(2026, 11, 8, h, m));
  });

  it("rolls a bare past time to tomorrow and keeps a future one today", () => {
    expect(parse("Standup at 9am").dueAt).toBe(local(2026, 11, 8, 9));
    expect(parse("Standup at 3pm").dueAt).toBe(local(2026, 11, 7, 15));
  });

  it("always produces canonical UTC timestamps", () => {
    expect(parse("Meet Sam tomorrow at 6pm").dueAt).toMatch(/Z$/);
  });

  it("means next week's day when said early in a week", () => {
    const monday = new TZDate(2026, 10, 9, 10, 0, 0, 0, ZONE);
    expect(parseTask("Call mum next friday", monday).dueAt).toBe("2026-11-20T00:00:00.000Z");
    expect(parseTask("Call mum friday", monday).dueAt).toBe("2026-11-13T00:00:00.000Z");
  });

  it("treats tonight as today evening", () => {
    expect(parse("Pack bags tonight").dueAt).toBe(local(2026, 11, 7, 20));
  });

  it.each([
    ["Task urgent", 4],
    ["Task p1", 4],
    ["Task high priority", 3],
    ["Task, important", 3],
    ["Task asap", 3],
    ["Task medium priority", 2],
    ["Task low priority", 1],
  ])("reads priority in %s", (input, pr) => {
    const p = parse(input);
    expect(p.priority).toBe(pr);
    expect(p.title).toBe("Task");
  });

  it("reads durations, without confusing reminders for them", () => {
    expect(parse("Write report for 2 hours").estimateMinutes).toBe(120);
    expect(parse("Write report for 1h 30m").estimateMinutes).toBe(90);
    expect(parse("Write report for 45 min").estimateMinutes).toBe(45);
    const r = parse("Dentist tomorrow at 3pm remind me 30 minutes before");
    expect(r.reminderMinutes).toBe(30);
    expect(r.estimateMinutes).toBeNull();
    expect(r.title).toBe("Dentist");
  });

  it("reads recurrence and gives it a first date", () => {
    expect(parse("Water plants every day").recurrence).toEqual({ freq: "daily", interval: 1 });
    expect(parse("Pay rent monthly").recurrence).toEqual({ freq: "monthly", interval: 1 });
    expect(parse("Review every 2 weeks").recurrence).toEqual({ freq: "weekly", interval: 2 });
    expect(parse("Standup every weekday").recurrence).toEqual({ freq: "weekly", interval: 1, weekdays: [1, 2, 3, 4, 5] });
    const p = parse("Gym every monday");
    expect(p.recurrence).toEqual({ freq: "weekly", interval: 1, weekdays: [1] });
    expect(p.dueAt).toBe("2026-11-09T00:00:00.000Z");
    expect(p.title).toBe("Gym");
  });

  it("reads project and label tags", () => {
    const p = parse("Fix login #work-stuff @backend @urgent-fix");
    expect(p.title).toBe("Fix login");
    expect(p.projectName).toBe("work stuff");
    expect(p.labelNames).toEqual(["backend", "urgent-fix"]);
  });

  it("combines everything and reports what it found", () => {
    const p = parse("Prepare slides friday at 2pm for 45 min high priority #work @deck");
    expect(p).toMatchObject({ title: "Prepare slides", priority: 3, estimateMinutes: 45, projectName: "work", labelNames: ["deck"] });
    expect(p.dueAt).toBe(local(2026, 11, 13, 14));
    expect(p.tokens.map((t) => t.kind).sort()).toEqual(["date", "duration", "label", "priority", "project", "time"]);
  });

  it("is deterministic and survives odd input", () => {
    expect(parse("A tomorrow")).toEqual(parse("A tomorrow"));
    for (const s of ["", "   ", ",,,", "tomorrow", "!!!", "@", "#", "at", "((((", "\\d+"]) expect(() => parse(s)).not.toThrow();
    expect(parse("tomorrow").title).toBe("");
  });
});
