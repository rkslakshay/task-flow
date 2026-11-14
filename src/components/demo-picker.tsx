"use client";

import { ArrowRight } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { cn } from "@/components/styles";
import { clearLocalData } from "@/lib/client/store";
import type { DemoAccount } from "@/lib/demo-accounts";

const useHydrated = () => useSyncExternalStore(() => () => {}, () => true, () => false);

/**
 * Signs in to a demo account through the local demo-mode endpoint. Whatever this browser
 * cached for the previous account (data, unsent changes, timers) is cleared first, so one
 * persona's data can never show up in another's.
 */
export async function enterDemo(email: string, next = "/") {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  await clearLocalData();
  const res = await fetch("/api/auth/demo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) }).catch(() => null);
  if (!res) throw new Error("Could not reach the server. Check your connection.");
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Could not open the demo account");
  location.assign(next);
}

const initials = (name: string) => name.split(" ").map((p) => p[0]).join("");

function Avatar({ account, size = "md" }: { account: DemoAccount; size?: "sm" | "md" }) {
  return (
    <span
      aria-hidden="true"
      className={cn("flex shrink-0 items-center justify-center rounded-full font-semibold text-[#0b0c0e]", size === "md" ? "size-11 text-sm" : "size-8 text-[11px]")}
      style={{ background: account.color }}
    >
      {initials(account.name)}
    </span>
  );
}

/** The full persona cards on /demo. */
export function DemoPicker({ accounts }: { accounts: DemoAccount[] }) {
  const hydrated = useHydrated();
  const [busy, setBusy] = useState<string | null>(null);
  const open = async (email: string, next = "/") => {
    setBusy(email);
    try {
      await enterDemo(email, next);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(null);
    }
  };
  return (
    <ul data-testid="demo-personas" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {accounts.map((a) => (
        <li key={a.email} className="card-sheen flex flex-col rounded-xl border border-line p-5">
          <div className="flex items-center gap-3">
            <Avatar account={a} />
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold">{a.name}</h2>
              <p className="truncate text-[13px] text-muted">{a.persona}</p>
            </div>
          </div>
          <p className="mt-4 text-[13px] leading-relaxed text-muted">{a.summary}</p>
          <h3 className="mt-4 text-[11px] font-medium uppercase tracking-[0.12em] text-faint">Worth a look</h3>
          <ul className="mt-2 flex-1 space-y-1">
            {a.highlights.map((h) => (
              <li key={h.label}>
                <button
                  type="button"
                  disabled={!hydrated || busy !== null}
                  onClick={() => void open(a.email, h.href)}
                  className="w-full rounded-md px-1.5 py-1 text-left text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-60"
                >
                  <span className="sr-only">Open {a.name}&apos;s account at: </span>
                  {h.label}
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            disabled={!hydrated || busy !== null}
            onClick={() => void open(a.email)}
            aria-label={`Open the demo as ${a.name}, ${a.persona}`}
            className="mt-5 inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-accent px-4 text-[13px] font-medium text-accent-fg transition-colors hover:bg-accent-strong disabled:opacity-60"
          >
            {busy === a.email ? "Opening..." : <>Open as {a.name.split(" ")[0]} <ArrowRight className="size-4" /></>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The compact list under the sign-in form. */
export function DemoQuickList({ accounts }: { accounts: DemoAccount[] }) {
  const hydrated = useHydrated();
  const [busy, setBusy] = useState<string | null>(null);
  const open = async (email: string) => {
    setBusy(email);
    try {
      await enterDemo(email);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(null);
    }
  };
  return (
    <ul className="space-y-1">
      {accounts.map((a) => (
        <li key={a.email}>
          <button
            type="button"
            disabled={!hydrated || busy !== null}
            onClick={() => void open(a.email)}
            aria-label={`Sign in as ${a.name}, ${a.persona}`}
            className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-2 disabled:opacity-60"
          >
            <Avatar account={a} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">{a.name}</span>
              <span className="block truncate text-xs text-muted">{a.persona}</span>
            </span>
            <span className="shrink-0 text-xs text-muted">{busy === a.email ? "Signing in..." : "Sign in"}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
