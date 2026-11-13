"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Copy, KeyRound } from "lucide-react";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { Button, Card, Field, Input } from "@/components/ui";
import { loginSchema, recoverSchema, registerSchema } from "@/lib/auth-schemas";
import { clearLocalData, prepareLocalDataFor } from "@/lib/client/store";
import type { DemoAccount } from "@/lib/demo-accounts";
import { safeNextPath } from "@/lib/safe-next";

async function post(path: string, body: unknown) {
  let res: Response;
  try {
    res = await fetch(`/api/auth/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Could not reach the server. Check your connection.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Something went wrong");
  return data as { ok: true; recoveryKey?: string };
}

/**
 * Submit stays disabled until scripts have loaded. Otherwise pressing Enter early makes the
 * browser submit the form itself; method="post" keeps the password out of the address even then.
 */
const useHydrated = () => useSyncExternalStore(() => () => {}, () => true, () => false);

const safeNext = () => safeNextPath(new URLSearchParams(location.search).get("next"), location.origin);

/** One-click sign-in for the seeded demo accounts. Shown only when they exist. */
function DemoAccounts({ accounts, password }: { accounts: DemoAccount[]; password: string }) {
  const hydrated = useHydrated();
  const [busy, setBusy] = useState<string | null>(null);
  const signInAs = async (email: string) => {
    setBusy(email);
    try {
      await post("login", { email, password });
      await prepareLocalDataFor(email);
      location.assign(safeNext());
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(null);
    }
  };
  return (
    <Card data-testid="demo-accounts" className="mt-4 p-4">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="text-[13px] font-medium">Demo accounts</h2>
        <p className="text-xs text-muted">
          Password for all: <code className="rounded bg-surface-3 px-1 font-mono text-ink">{password}</code>
        </p>
      </div>
      <ul className="space-y-1">
        {accounts.map((a) => (
          <li key={a.email}>
            <button
              type="button"
              disabled={!hydrated || busy !== null}
              onClick={() => void signInAs(a.email)}
              aria-label={`Sign in as ${a.name}, ${a.persona}`}
              className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-2 disabled:opacity-60"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-[#0b0c0e]" style={{ background: a.color }} aria-hidden="true">
                {a.name.split(" ").map((p) => p[0]).join("")}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">{a.name}</span>
                <span className="block truncate text-xs text-muted">{a.persona} · {a.email}</span>
              </span>
              <span className="shrink-0 text-xs text-muted">{busy === a.email ? "Signing in..." : "Sign in"}</span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function LoginForm({ demoAccounts = [], demoPassword = "" }: { demoAccounts?: DemoAccount[]; demoPassword?: string }) {
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<z.input<typeof loginSchema>>({ resolver: zodResolver(loginSchema) });
  const { errors, isSubmitting } = formState;
  const hydrated = useHydrated();
  return (
    <>
    <Card className="p-6">
      <h1 className="text-base font-semibold">Welcome back</h1>
      <p className="mb-5 mt-0.5 text-[13px] text-muted">Sign in to your workspace.</p>
      <form
        className="space-y-3.5"
        method="post"
        noValidate
        onSubmit={handleSubmit(async (v) => {
          setError(null);
          try {
            await post("login", v);
            await prepareLocalDataFor(v.email);
            location.assign(safeNext());
          } catch (e) {
            setError((e as Error).message);
          }
        })}
      >
        <Field label="Email" error={errors.email?.message}>
          <Input type="email" autoComplete="email" autoFocus {...register("email")} />
        </Field>
        <Field label="Password" error={errors.password?.message}>
          <Input type="password" autoComplete="current-password" {...register("password")} />
        </Field>
        {error ? <p role="alert" className="text-[13px] text-danger">{error}</p> : null}
        <Button type="submit" variant="primary" className="w-full" disabled={isSubmitting || !hydrated}>
          {isSubmitting ? "Signing in..." : "Sign in"}
        </Button>
      </form>
      <div className="mt-4 flex justify-between text-[13px]">
        <Link href="/register" className="text-muted hover:text-ink">Create an account</Link>
        <Link href="/forgot" className="text-muted hover:text-ink">Forgot password?</Link>
      </div>
    </Card>
    {demoAccounts.length > 0 && <DemoAccounts accounts={demoAccounts} password={demoPassword} />}
    </>
  );
}

function RecoveryKeyPanel({ recoveryKey, title, body }: { recoveryKey: string; title: string; body: string }) {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  return (
    <Card className="p-6">
      <div className="mb-3 flex size-10 items-center justify-center rounded-xl bg-accent/15 text-accent">
        <KeyRound className="size-5" />
      </div>
      <h1 className="text-base font-semibold">{title}</h1>
      <p className="mt-1 text-[13px] text-muted">{body}</p>
      <div className="my-4 flex items-center justify-between gap-2 rounded-lg border border-line-strong bg-surface-2 px-3 py-2.5">
        <code data-testid="recovery-key" className="font-mono text-[13px] tracking-wide">{recoveryKey}</code>
        <Button
          size="iconSm"
          variant="ghost"
          aria-label="Copy recovery key"
          onClick={async () => {
            await navigator.clipboard.writeText(recoveryKey).catch(() => toast.error("Could not copy. Please write it down."));
            setCopied(true);
          }}
        >
          {copied ? <Check /> : <Copy />}
        </Button>
      </div>
      <label className="mb-4 flex items-center gap-2 text-[13px] text-muted">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="accent-[var(--accent)]" />
        I have saved this key somewhere safe
      </label>
      <Button variant="primary" className="w-full" disabled={!saved} onClick={() => location.assign("/")}>
        Continue to TaskFlow
      </Button>
    </Card>
  );
}

export function RegisterForm() {
  const [error, setError] = useState<string | null>(null);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<z.input<typeof registerSchema>>({ resolver: zodResolver(registerSchema) });
  const { errors, isSubmitting } = formState;
  const hydrated = useHydrated();
  if (recoveryKey) {
    return <RecoveryKeyPanel recoveryKey={recoveryKey} title="Save your recovery key" body="TaskFlow does not send email, so this key is the only way to reset a forgotten password. It will not be shown again." />;
  }
  return (
    <Card className="p-6">
      <h1 className="text-base font-semibold">Create your account</h1>
      <p className="mb-5 mt-0.5 text-[13px] text-muted">Your data stays in your own database.</p>
      <form
        className="space-y-3.5"
        method="post"
        noValidate
        onSubmit={handleSubmit(async (v) => {
          setError(null);
          try {
            const res = await post("register", { ...v, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
            await clearLocalData();
            setRecoveryKey(res.recoveryKey!);
          } catch (e) {
            setError((e as Error).message);
          }
        })}
      >
        <Field label="Name" error={errors.name?.message}>
          <Input autoComplete="name" autoFocus {...register("name")} />
        </Field>
        <Field label="Email" error={errors.email?.message}>
          <Input type="email" autoComplete="email" {...register("email")} />
        </Field>
        <Field label="Password" error={errors.password?.message} hint="At least 8 characters">
          <Input type="password" autoComplete="new-password" {...register("password")} />
        </Field>
        {error ? <p role="alert" className="text-[13px] text-danger">{error}</p> : null}
        <Button type="submit" variant="primary" className="w-full" disabled={isSubmitting || !hydrated}>
          {isSubmitting ? "Creating account..." : "Create account"}
        </Button>
      </form>
      <p className="mt-4 text-center text-[13px] text-muted">
        Already have an account? <Link href="/login" className="text-ink hover:underline">Sign in</Link>
      </p>
    </Card>
  );
}

export function ForgotForm() {
  const [error, setError] = useState<string | null>(null);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<z.input<typeof recoverSchema>>({ resolver: zodResolver(recoverSchema) });
  const { errors, isSubmitting } = formState;
  const hydrated = useHydrated();
  if (recoveryKey) {
    return <RecoveryKeyPanel recoveryKey={recoveryKey} title="Password updated" body="Your old recovery key no longer works. Here is your new one. It will not be shown again." />;
  }
  return (
    <Card className="p-6">
      <h1 className="text-base font-semibold">Reset your password</h1>
      <p className="mb-5 mt-0.5 text-[13px] text-muted">Use the recovery key you saved when you created your account.</p>
      <form
        className="space-y-3.5"
        method="post"
        noValidate
        onSubmit={handleSubmit(async (v) => {
          setError(null);
          try {
            const res = await post("recover", v);
            await prepareLocalDataFor(v.email);
            setRecoveryKey(res.recoveryKey!);
          } catch (e) {
            setError((e as Error).message);
          }
        })}
      >
        <Field label="Email" error={errors.email?.message}>
          <Input type="email" autoComplete="email" autoFocus {...register("email")} />
        </Field>
        <Field label="Recovery key" error={errors.recoveryKey?.message}>
          <Input className="font-mono" placeholder="XXXX-XXXX-XXXX-XXXX" autoComplete="off" {...register("recoveryKey")} />
        </Field>
        <Field label="New password" error={errors.password?.message}>
          <Input type="password" autoComplete="new-password" {...register("password")} />
        </Field>
        {error ? <p role="alert" className="text-[13px] text-danger">{error}</p> : null}
        <Button type="submit" variant="primary" className="w-full" disabled={isSubmitting || !hydrated}>
          {isSubmitting ? "Resetting..." : "Reset password"}
        </Button>
      </form>
      <p className="mt-4 text-center text-[13px]">
        <Link href="/login" className="text-muted hover:text-ink">Back to sign in</Link>
      </p>
    </Card>
  );
}
