"use client";

import { AlertTriangle, BarChart3, CheckCircle2, Flame, Target, Timer } from "lucide-react";
import { useMemo } from "react";
import { BarsChart, LinesChart, RankBars, SERIES_1, SERIES_2 } from "@/components/charts";
import { Card, CardHeader, Empty, PageHeader, Stat } from "@/components/ui";
import { dailyCompletion, focusByDay, focusStats, habitConsistency, monthlyTrend, overdueTasks, priorityDistribution, productivityStreak, projectProgressAll, qualityStats, weeklyTrend } from "@/lib/analytics";
import { useData } from "@/lib/client/store";
import { formatMinutes, todayKey } from "@/lib/dates";
import { priorityMeta } from "@/lib/types";

export default function AnalyticsPage() {
  const tasks = useData((d) => d.tasks);
  const projects = useData((d) => d.projects);
  const habits = useData((d) => d.habits);
  const habitLogs = useData((d) => d.habitLogs);
  const sessions = useData((d) => d.focusSessions);
  const weekStart = useData((d) => d.user.settings.weekStart);
  const today = todayKey();

  const a = useMemo(() => {
    const top = tasks.filter((t) => !t.parentId);
    return {
      completedTotal: top.filter((t) => t.completedAt).length,
      daily: dailyCompletion(tasks, today, 14),
      weekly: weeklyTrend(tasks, today, weekStart, 12),
      monthly: monthlyTrend(tasks, today, 12),
      streak: productivityStreak(tasks, today),
      priorities: priorityDistribution(tasks),
      overdue: overdueTasks(tasks),
      quality: qualityStats(tasks),
      focus: focusStats(sessions, today),
      focusDaily: focusByDay(sessions, today, 14),
      habits: habitConsistency({ habits, habitLogs }, today, weekStart),
      projects: projectProgressAll({ projects, tasks }).filter((p) => p.total > 0),
    };
  }, [tasks, projects, habits, habitLogs, sessions, weekStart, today]);

  if (!tasks.length && !sessions.length && !habits.length) {
    return (
      <>
        <PageHeader title="Analytics" />
        <Card><Empty icon={<BarChart3 />} title="Nothing to measure yet" body="These charts only ever show your real activity. Complete some tasks, log habits or run a focus session and they fill in." /></Card>
      </>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Analytics" subtitle="Computed live from your own activity." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Tasks completed" value={a.completedTotal} icon={<CheckCircle2 />} hint={a.quality.onTimeRate !== null ? `${a.quality.onTimeRate}% on time` : "All time"} />
        <Stat label="Current streak" value={`${a.streak.current}d`} icon={<Flame />} hint={`Longest: ${a.streak.longest}d`} />
        <Stat label="Overdue now" value={a.overdue.length} icon={<AlertTriangle />} tone={a.overdue.length ? "var(--danger)" : undefined} hint={a.overdue.length ? "Check the Day Planner" : "All on track"} />
        <Stat label="Focus, 7 days" value={formatMinutes(a.focus.weekMinutes)} icon={<Timer />} hint={`${a.focus.completedSessions} sessions all time`} />
      </div>

      <Card>
        <CardHeader title="Daily completion" subtitle="Tasks added vs completed, last 14 days" />
        <div className="px-3 pb-3">
          <BarsChart data={a.daily} xKey="label" series={[{ key: "completed", name: "Completed", color: SERIES_1 }, { key: "created", name: "Added", color: SERIES_2 }]} height={220} caption="Tasks completed and added per day" />
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Weekly trend" subtitle="Completed per week, last 12 weeks" />
          <div className="px-3 pb-3"><LinesChart data={a.weekly} xKey="label" series={[{ key: "completed", name: "Completed" }]} caption="Tasks completed per week" /></div>
        </Card>
        <Card>
          <CardHeader title="Monthly trend" subtitle="Completed per month, last 12 months" />
          <div className="px-3 pb-3"><BarsChart data={a.monthly} xKey="label" series={[{ key: "completed", name: "Completed" }]} caption="Tasks completed per month" gridLabels={0} /></div>
        </Card>
        <Card>
          <CardHeader title="Focus time" subtitle="Minutes per day, last 14 days" />
          <div className="px-3 pb-3"><BarsChart data={a.focusDaily} xKey="label" series={[{ key: "minutes", name: "Focus" }]} unit="m" caption="Minutes of focus per day" /></div>
        </Card>
        <Card>
          <CardHeader title="Open tasks by priority" />
          <div className="px-4 pb-4">
            <RankBars items={a.priorities.map((p) => ({ key: String(p.priority), label: priorityMeta(p.priority).label, value: p.count, color: priorityMeta(p.priority).color }))} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Habit consistency" subtitle="Share of expected check-ins, recent weeks" />
          <div className="px-4 pb-4">
            {a.habits.length ? <RankBars unit="%" items={a.habits.map((h) => ({ key: h.id, label: h.name, value: h.consistency, color: h.color, hint: `· ${h.current} ${h.unit}` }))} /> : <p className="py-6 text-center text-[13px] text-faint">No active habits</p>}
          </div>
        </Card>
        <Card>
          <CardHeader title="Project progress" subtitle="Percent of tasks done" action={<Target className="size-3.5 text-faint" />} />
          <div className="px-4 pb-4">
            {a.projects.length ? <RankBars unit="%" items={a.projects.map((p) => ({ key: p.id, label: p.name, value: p.percent, color: p.color, hint: `· ${p.done}/${p.total}` }))} /> : <p className="py-6 text-center text-[13px] text-faint">No projects with tasks yet</p>}
          </div>
        </Card>
      </div>
      {a.quality.estimateRatio !== null && a.quality.estimateSamples >= 3 && (
        <Card className="px-4 py-3 text-[13px] text-muted">
          Across {a.quality.estimateSamples} tasks with both numbers recorded, work took <span className="tabular font-medium text-ink">{a.quality.estimateRatio.toFixed(2)}x</span> your estimate.
        </Card>
      )}
    </div>
  );
}
