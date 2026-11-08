"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/**
 * Shared chart grammar: thin marks with 4px rounded data ends, one axis, recessive
 * grid, hover tooltips on every chart, a legend whenever there are 2+ series, and a
 * screen-reader table with the same numbers.
 */

export const SERIES_1 = "var(--series-1)";
export const SERIES_2 = "var(--series-2)";

type Datum = Record<string, string | number>;
export type Series = { key: string; name: string; color?: string };

function ChartTooltip({ active, payload, label, unit }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; unit?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line-strong bg-surface-3 px-2.5 py-1.5 text-xs shadow-float">
      <p className="mb-0.5 text-muted">{label}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-1.5">
          <span className="size-2 rounded-sm" style={{ background: p.color }} />
          <span className="text-muted">{p.name}</span>
          <span className="tabular ml-auto pl-3 font-medium">{p.value}{unit ?? ""}</span>
        </p>
      ))}
    </div>
  );
}

function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <ul className="mb-1 flex flex-wrap gap-3 px-1 text-xs text-muted">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span className="size-2 rounded-sm" style={{ background: s.color ?? "var(--accent)" }} />
          {s.name}
        </li>
      ))}
    </ul>
  );
}

function DataTable({ data, xKey, series, caption }: { data: Datum[]; xKey: string; series: Series[]; caption: string }) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th>{xKey}</th>
          {series.map((s) => <th key={s.key}>{s.name}</th>)}
        </tr>
      </thead>
      <tbody>
        {data.map((d, i) => (
          <tr key={i}>
            <td>{d[xKey]}</td>
            {series.map((s) => <td key={s.key}>{d[s.key]}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Recharts measures its container, so it only mounts in the browser. */
function ChartFrame({ height, children }: { height: number; children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);
  return <div style={{ height }}>{mounted ? children : null}</div>;
}

const axisTick = { fill: "var(--faint)", fontSize: 11 };

export function BarsChart({ data, xKey, series, height = 200, caption, unit, gridLabels }: { data: Datum[]; xKey: string; series: Series[]; height?: number; caption: string; unit?: string; gridLabels?: number }) {
  return (
    <figure aria-label={caption}>
      <Legend series={series} />
      <ChartFrame height={height}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={data} margin={{ top: 6, right: 4, bottom: 0, left: -24 }} barGap={2} barCategoryGap="30%">
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey={xKey} tick={axisTick} tickLine={false} axisLine={{ stroke: "var(--border)" }} interval={gridLabels ?? "preserveStartEnd"} minTickGap={12} />
            <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
            <Tooltip cursor={{ fill: "var(--surface-2)" }} content={<ChartTooltip unit={unit} />} />
            {series.map((s) => (
              <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color ?? "var(--accent)"} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </ChartFrame>
      <DataTable data={data} xKey={xKey} series={series} caption={caption} />
    </figure>
  );
}

export function LinesChart({ data, xKey, series, height = 200, caption, unit }: { data: Datum[]; xKey: string; series: Series[]; height?: number; caption: string; unit?: string }) {
  return (
    <figure aria-label={caption}>
      <Legend series={series} />
      <ChartFrame height={height}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <LineChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: -24 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey={xKey} tick={axisTick} tickLine={false} axisLine={{ stroke: "var(--border)" }} minTickGap={16} />
            <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
            <Tooltip cursor={{ stroke: "var(--border-strong)" }} content={<ChartTooltip unit={unit} />} />
            {series.map((s) => (
              <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color ?? "var(--accent)"} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </ChartFrame>
      <DataTable data={data} xKey={xKey} series={series} caption={caption} />
    </figure>
  );
}

/** Horizontal labelled bars: better than a pie for comparing a handful of categories. */
export function RankBars({ items, unit = "" }: { items: { key: string; label: string; value: number; color: string; hint?: string }[]; unit?: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-2.5">
      {items.map((i) => (
        <li key={i.key} title={`${i.label}: ${i.value}${unit}`}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-1.5 text-muted">
              <span className="size-2 shrink-0 rounded-sm" style={{ background: i.color }} />
              <span className="truncate">{i.label}</span>
            </span>
            <span className="tabular shrink-0 font-medium">{i.value}{unit}{i.hint ? <span className="ml-1 font-normal text-faint">{i.hint}</span> : null}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
            <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${(i.value / max) * 100}%`, background: i.color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ProgressRing({ value, size = 76, stroke = 7, label }: { value: number; size?: number; stroke?: number; label: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label}: ${Math.round(v)}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--accent)"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - v / 100)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: "stroke-dashoffset .6s ease-out" }}
      />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fill="var(--text)" fontSize={size * 0.22} fontWeight={600} style={{ fontVariantNumeric: "tabular-nums" }}>
        {Math.round(v)}%
      </text>
    </svg>
  );
}
