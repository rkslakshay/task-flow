"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { cn } from "@/components/ui";

export type PreviewTab = { id: string; label: string; src: string; title: string; body: string; persona: string };

/**
 * Real screenshots of the app, one per area. A WAI-ARIA tab list: arrow keys move
 * between tabs, and only the selected panel is in the tab order.
 */
export function PreviewTabs({ tabs }: { tabs: PreviewTab[] }) {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const select = (i: number) => {
    const next = (i + tabs.length) % tabs.length;
    setActive(next);
    refs.current[next]?.focus();
  };
  const tab = tabs[active];
  return (
    <div>
      <div role="tablist" aria-label="Product areas" className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:justify-center sm:px-0">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="tab"
            id={`preview-tab-${t.id}`}
            aria-selected={i === active}
            aria-controls={`preview-panel-${t.id}`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") select(i + 1);
              else if (e.key === "ArrowLeft") select(i - 1);
              else if (e.key === "Home") select(0);
              else if (e.key === "End") select(tabs.length - 1);
              else return;
              e.preventDefault();
            }}
            className={cn(
              "shrink-0 rounded-full border px-3.5 py-1.5 text-[13px] transition-colors",
              i === active ? "border-accent/50 bg-accent/12 text-ink" : "border-line text-muted hover:border-line-strong hover:text-ink",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`preview-panel-${tab.id}`} aria-labelledby={`preview-tab-${tab.id}`} tabIndex={0} className="mt-6 rounded-2xl">
        <div className="grid items-start gap-6 lg:grid-cols-[1fr_260px]">
          <figure className="overflow-hidden rounded-xl border border-line-strong bg-surface shadow-float">
            <Image key={tab.src} src={tab.src} alt={`${tab.title}: a screenshot of the real app`} width={1440} height={900} sizes="(min-width: 1024px) 860px, 100vw" className="h-auto w-full" />
          </figure>
          <div className="lg:pt-4">
            <h3 className="text-lg font-semibold tracking-tight">{tab.title}</h3>
            <p className="mt-2 text-[14px] leading-relaxed text-muted">{tab.body}</p>
            <p className="mt-4 text-xs text-faint">Shown: {tab.persona}, one of the five demo accounts.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
