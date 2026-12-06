"use client";

import { Download, KeyRound, Laptop, LogOut, Moon, Plus, Sun, Trash2, Upload, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { showGetStarted } from "@/components/onboarding";
import { signOut } from "@/components/shell/app-shell";
import { Button, buttonStyles, Card, CardHeader, Checkbox, cn, ColorPicker, Confirm, Dialog, Field, Input, PageHeader, Popover, PopoverContent, PopoverTrigger, Select, Switch } from "@/components/ui";
import { isBackup } from "@/lib/backup";
import { newId } from "@/lib/client/actions";
import { permission, requestPermission } from "@/lib/client/notify";
import { clearLocalData, dispatch, refresh, useData, useReadOnly, useStore } from "@/lib/client/store";
import { at, browserZone, format } from "@/lib/dates";
import { PALETTE, PRIORITIES, type Settings } from "@/lib/types";

const ACCENTS: { id: Settings["accent"]; color: string; label: string }[] = [
  { id: "mint", color: "#a65d45", label: "Terracotta" },
  { id: "iris", color: "#78815b", label: "Olive" },
  { id: "ember", color: "#b08a3e", label: "Ochre" },
  { id: "rose", color: "#b0646f", label: "Rose" },
  { id: "sky", color: "#5f7a86", label: "Slate" },
];

const setSetting = (patch: Partial<Settings>) => dispatch({ type: "settings.update", settings: patch });

function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <div className="min-w-0">
        <p className="text-[13px]">{label}</p>
        {hint ? <p className="text-xs text-faint">{hint}</p> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function DraftInput({ value, onCommit, ...props }: { value: string; onCommit: (v: string) => void } & Omit<React.ComponentProps<typeof Input>, "value">) {
  const [v, setV] = useState(value);
  const [synced, setSynced] = useState(value);
  if (value !== synced) {
    setSynced(value);
    setV(value);
  }
  return <Input {...props} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v !== value) onCommit(v); }} />;
}

function NumberSetting({ label, hint, value, min, max, onCommit }: { label: string; hint?: string; value: number; min: number; max: number; onCommit: (n: number) => void }) {
  return (
    <Row label={label} hint={hint}>
      <DraftInput aria-label={label} className="w-20 text-right" type="number" min={min} max={max} value={String(value)} onCommit={(s) => { const n = Number(s); if (Number.isFinite(n)) onCommit(Math.min(max, Math.max(min, Math.round(n)))); }} />
    </Row>
  );
}

async function authPost(path: string, body: unknown) {
  const res = await fetch(`/api/auth/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Something went wrong");
  return data as { recoveryKey?: string };
}

function ProfileSection() {
  const user = useData((d) => d.user);
  const [email, setEmail] = useState(user.email);
  const [emailPw, setEmailPw] = useState("");
  return (
    <Card>
      <CardHeader title="Profile" />
      <div className="space-y-3 px-4 pb-4">
        <Field label="Name">
          <DraftInput value={user.name} onCommit={(v) => { if (v.trim()) dispatch({ type: "settings.update", name: v.trim() }); }} />
        </Field>
        <form
          className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await authPost("change-email", { email, password: emailPw });
              setEmailPw("");
              toast.success("Email updated");
              void refresh();
            } catch (err) {
              toast.error((err as Error).message);
            }
          }}
        >
          <Field label="Email"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Confirm with password"><Input type="password" autoComplete="current-password" value={emailPw} onChange={(e) => setEmailPw(e.target.value)} /></Field>
          <Button type="submit" disabled={email === user.email || !emailPw}>Change</Button>
        </form>
      </div>
    </Card>
  );
}

function AppearanceSection() {
  const s = useData((d) => d.user.settings);
  return (
    <Card>
      <CardHeader title="Appearance" />
      <div className="divide-y divide-line px-4 pb-1.5">
        <Row label="Theme">
          <div className="flex gap-1">
            {([["dark", <Moon key="d" />], ["light", <Sun key="l" />], ["system", <Laptop key="s" />]] as const).map(([id, icon]) => (
              <Button key={id} size="sm" aria-pressed={s.theme === id} className={cn("capitalize", s.theme === id && "border-accent bg-surface-3")} onClick={() => setSetting({ theme: id })}>{icon} {id}</Button>
            ))}
          </div>
        </Row>
        <Row label="Accent color">
          <div className="flex gap-1.5">
            {ACCENTS.map((a) => (
              <button key={a.id} type="button" aria-label={a.label} aria-pressed={s.accent === a.id} onClick={() => setSetting({ accent: a.id })} className={cn("size-6 rounded-full transition-transform hover:scale-110", s.accent === a.id && "ring-2 ring-ink/70 ring-offset-2 ring-offset-surface")} style={{ background: a.color }} />
            ))}
          </div>
        </Row>
        <Row label="Getting-started checklist" hint="Five first steps, shown on the dashboard.">
          {s.onboardingDismissed ? (
            <Button size="sm" onClick={showGetStarted}>Show on dashboard</Button>
          ) : (
            <span className="text-xs text-muted">Showing on the dashboard</span>
          )}
        </Row>
      </div>
    </Card>
  );
}

function PreferencesSection() {
  const s = useData((d) => d.user.settings);
  const zones = useMemo(() => {
    const supported = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
    return [...new Set(["UTC", browserZone(), s.timezone, ...supported])].map((z) => ({ value: z, label: z.replace(/_/g, " ") }));
  }, [s.timezone]);
  return (
    <Card>
      <CardHeader title="Time and planning" />
      <div className="divide-y divide-line px-4 pb-1.5">
        <Row label="Timezone" hint={s.timezone !== browserZone() ? `This device is set to ${browserZone()}` : "Matches this device"}>
          <Select ariaLabel="Timezone" className="w-48" value={s.timezone} onValueChange={(v) => setSetting({ timezone: v })} options={zones} />
        </Row>
        <Row label="Week starts on">
          <Select ariaLabel="Week starts on" className="w-32" value={String(s.weekStart)} onValueChange={(v) => setSetting({ weekStart: Number(v) as 0 | 1 })} options={[{ value: "1", label: "Monday" }, { value: "0", label: "Sunday" }]} />
        </Row>
        <Row label="Default priority" hint="For new tasks with no priority stated">
          <Select ariaLabel="Default priority" className="w-32" value={String(s.defaultPriority)} onValueChange={(v) => setSetting({ defaultPriority: Number(v) })} options={PRIORITIES.map((p) => ({ value: String(p.id), label: p.label, color: p.color }))} />
        </Row>
        <Row label="Working hours" hint="Used by the Day Planner">
          <div className="flex items-center gap-1.5">
            <DraftInput aria-label="Working hours start" type="time" className="w-28" value={s.workStart} onCommit={(v) => { if (v) setSetting({ workStart: v }); }} />
            <span className="text-faint">to</span>
            <DraftInput aria-label="Working hours end" type="time" className="w-28" value={s.workEnd} onCommit={(v) => { if (v) setSetting({ workEnd: v }); }} />
          </div>
        </Row>
        <NumberSetting label="Daily capacity (minutes)" hint="More than this is flagged as overloaded" value={s.dayCapacityMinutes} min={30} max={1440} onCommit={(n) => setSetting({ dayCapacityMinutes: n })} />
        <NumberSetting label="Default estimate (minutes)" hint="For tasks with no estimate" value={s.defaultEstimateMinutes} min={5} max={480} onCommit={(n) => setSetting({ defaultEstimateMinutes: n })} />
        <NumberSetting label="Focus session (minutes)" value={s.pomodoroWork} min={1} max={180} onCommit={(n) => setSetting({ pomodoroWork: n })} />
        <NumberSetting label="Short break (minutes)" value={s.pomodoroShort} min={1} max={60} onCommit={(n) => setSetting({ pomodoroShort: n })} />
        <NumberSetting label="Long break (minutes)" value={s.pomodoroLong} min={1} max={120} onCommit={(n) => setSetting({ pomodoroLong: n })} />
        <NumberSetting label="Sessions before a long break" value={s.pomodoroLongEvery} min={2} max={12} onCommit={(n) => setSetting({ pomodoroLongEvery: n })} />
      </div>
    </Card>
  );
}

function NotificationSection() {
  const s = useData((d) => d.user.settings);
  const [perm, setPerm] = useState<string>("default");
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setPerm(permission()), []);
  return (
    <Card>
      <CardHeader title="Notifications" subtitle="Rules run while TaskFlow is open in a tab or as an installed app. Browsers cannot run them when it is fully closed." />
      <div className="divide-y divide-line px-4 pb-1.5">
        <Row label="System notifications" hint={perm === "denied" ? "Blocked. Allow notifications for this site in your browser settings." : "Show alerts outside the app window"}>
          <Switch
            label="System notifications"
            checked={s.notifyBrowser && perm === "granted"}
            onCheckedChange={async (v) => {
              if (!v) return setSetting({ notifyBrowser: false });
              const p = await requestPermission();
              setPerm(p);
              if (p === "granted") setSetting({ notifyBrowser: true });
              else toast.error("Notification permission was not granted");
            }}
          />
        </Row>
        <Row label="Due-date reminders"><Switch label="Due-date reminders" checked={s.notifyDue} onCheckedChange={(v) => setSetting({ notifyDue: v })} /></Row>
        <Row label="Overdue alerts"><Switch label="Overdue alerts" checked={s.notifyOverdue} onCheckedChange={(v) => setSetting({ notifyOverdue: v })} /></Row>
        <Row label="Habit reminders"><Switch label="Habit reminders" checked={s.notifyHabits} onCheckedChange={(v) => setSetting({ notifyHabits: v })} /></Row>
        <Row label="Focus notifications"><Switch label="Focus notifications" checked={s.notifyFocus} onCheckedChange={(v) => setSetting({ notifyFocus: v })} /></Row>
        <NumberSetting label="Default reminder (minutes before)" hint="0 turns default reminders off" value={s.defaultReminderMinutes} min={0} max={10080} onCommit={(n) => setSetting({ defaultReminderMinutes: n })} />
      </div>
    </Card>
  );
}

function TagManager({ title, items, kind }: { title: string; items: { id: string; name: string; color: string }[]; kind: "label" | "category" }) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(PALETTE[1]);
  const add = () => {
    const clean = name.trim();
    if (!clean) return;
    dispatch({ type: `${kind}.create`, data: { id: newId(), name: clean, color } } as never);
    setName("");
  };
  const tasks = useData((d) => d.tasks);
  const usage = (id: string) => tasks.filter((t) => (kind === "label" ? t.labelIds.includes(id) : t.categoryId === id)).length;
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-muted">{title}</p>
      {/* Renaming keeps every assignment; deleting removes it from tasks, so it asks first. */}
      <ul className="mb-2 divide-y divide-line rounded-lg border border-line">
        {items.map((i) => {
          const used = usage(i.id);
          return (
            <li key={i.id} className="flex items-center gap-2 px-2 py-1.5">
              <Popover>
                <PopoverTrigger asChild>
                  <button type="button" aria-label={`Colour of ${i.name}`} className="size-5 shrink-0 rounded-full ring-1 ring-line-strong" style={{ background: i.color }} />
                </PopoverTrigger>
                <PopoverContent className="w-auto">
                  <ColorPicker colors={PALETTE} value={i.color} onChange={(c) => dispatch({ type: `${kind}.update`, id: i.id, patch: { color: c } } as never)} />
                </PopoverContent>
              </Popover>
              <DraftInput aria-label={`Rename ${i.name}`} className="h-8 min-w-0 flex-1 border-transparent bg-transparent hover:border-line" maxLength={60} value={i.name} onCommit={(v) => { if (v.trim()) dispatch({ type: `${kind}.update`, id: i.id, patch: { name: v.trim() } } as never); }} />
              <span className="tabular shrink-0 text-xs text-faint">{used} task{used === 1 ? "" : "s"}</span>
              <Button size="iconSm" variant="ghost" aria-label={`Delete ${i.name}`} onClick={() => (used ? setDeleting(i) : dispatch({ type: `${kind}.delete`, id: i.id } as never))}><X /></Button>
            </li>
          );
        })}
        {!items.length && <li className="px-3 py-2 text-xs text-faint">None yet</li>}
      </ul>
      <Confirm
        open={!!deleting}
        onOpenChange={(v) => { if (!v) setDeleting(null); }}
        title={`Delete "${deleting?.name}"?`}
        body={`It will be removed from ${deleting ? usage(deleting.id) : 0} task(s). The tasks themselves are kept.`}
        onConfirm={() => deleting && dispatch({ type: `${kind}.delete`, id: deleting.id } as never)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label={`New ${kind} name`} className="w-44" placeholder={`New ${kind}`} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
        <ColorPicker colors={PALETTE} value={color} onChange={setColor} />
        <Button size="icon" aria-label={`Add ${kind}`} onClick={add}><Plus /></Button>
      </div>
    </div>
  );
}

function OrganiseSection() {
  const labels = useData((d) => d.labels);
  const categories = useData((d) => d.categories);
  return (
    <Card>
      <CardHeader title="Labels and categories" />
      <div className="space-y-4 px-4 pb-4">
        <TagManager title="Labels" kind="label" items={labels} />
        <TagManager title="Categories" kind="category" items={categories} />
      </div>
    </Card>
  );
}

type BackupPreview = { name: string; text: string; error?: string; summary?: { exportedAt: string; otherAccount: boolean; counts: [string, number][] } };

const LAST_BACKUP_KEY = "taskflow:last-backup";

function readPreview(file: File, text: string, userId: string): BackupPreview {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { name: file.name, text, error: "This file is not valid JSON, so it cannot be a TaskFlow backup." };
  }
  if (!isBackup(parsed)) return { name: file.name, text, error: "This file is not a TaskFlow backup, or it comes from a newer version of TaskFlow." };
  const d = parsed.data;
  const counts: [string, number][] = [
    ["tasks", d.tasks.filter((t) => !t.parentId).length],
    ["subtasks", d.tasks.filter((t) => t.parentId).length],
    ["projects", d.projects?.length ?? 0],
    ["habits", d.habits?.length ?? 0],
    ["goals", d.goals?.length ?? 0],
    ["focus sessions", d.focusSessions?.length ?? 0],
  ];
  return { name: file.name, text, summary: { exportedAt: parsed.exportedAt, otherAccount: parsed.userId !== userId, counts } };
}

function DataSection() {
  const readOnly = useReadOnly();
  const fileRef = useRef<HTMLInputElement>(null);
  const userId = useData((d) => d.user.id);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  const queue = useStore((s) => s.pending.length);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLastBackup(localStorage.getItem(LAST_BACKUP_KEY));
    } catch {}
  }, []);

  const importFile = async (mode: "merge" | "replace") => {
    if (!preview?.summary) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/backup?mode=${mode}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: preview.text });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Import failed");
      toast.success(mode === "replace" ? "Backup restored" : "Backup merged");
      await refresh();
      setPreview(null);
      setConfirmReplace(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const [openedAt] = useState(() => Date.now());
  const days = lastBackup ? Math.max(0, Math.floor((openedAt - Date.parse(lastBackup)) / 86400000)) : null;

  return (
    <Card id="backup" className="scroll-mt-4">
      <CardHeader title="Import, export and backup" subtitle="A backup is a single JSON file with all your data. No passwords are included." />
      <div className="space-y-3 px-4 pb-4">
        <p data-testid="last-backup" className={cn("text-xs", days === null || days > 14 ? "text-warning" : "text-muted")}>
          {days === null ? "No backup downloaded on this device yet." : days === 0 ? "Last backup downloaded today." : `Last backup downloaded ${days} day${days === 1 ? "" : "s"} ago.`}
          {(days === null || days > 14) && " Keep a recent copy somewhere other than this computer."}
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/backup"
            download
            className={buttonStyles()}
            onClick={() => {
              const at = new Date().toISOString();
              try {
                localStorage.setItem(LAST_BACKUP_KEY, at);
              } catch {}
              setLastBackup(at);
            }}
          >
            <Download /> Download backup
          </a>
          <Button disabled={readOnly} title={readOnly ? "Not available in a shared demo account" : undefined} onClick={() => fileRef.current?.click()}><Upload /> Import or restore</Button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          aria-label="Backup file"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setConfirmReplace(false);
            setPreview(readPreview(file, await file.text(), userId));
          }}
        />
        {queue > 0 && <p className="text-xs text-warning">{queue} change{queue === 1 ? "" : "s"} waiting to sync will not be in a backup until you reconnect.</p>}
      </div>
      <Dialog open={!!preview} onOpenChange={(v) => { if (!v) setPreview(null); }} title="Import backup" description={preview?.name}>
        {preview?.error ? (
          <>
            <p role="alert" className="text-[13px] text-danger">{preview.error}</p>
            <div className="mt-4 flex justify-end">
              <Button onClick={() => setPreview(null)}>Close</Button>
            </div>
          </>
        ) : preview?.summary ? (
          <>
            <p className="text-[13px] text-muted">
              Made {format(at(preview.summary.exportedAt), "MMM d, yyyy 'at' h:mm a")}
              {preview.summary.otherAccount ? " from a different account; everything gets new ids, so nothing clashes." : "."}
            </p>
            <ul data-testid="backup-summary" className="my-3 grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg border border-line bg-surface-2/50 px-3 py-2 text-[13px] sm:grid-cols-3">
              {preview.summary.counts.map(([label, n]) => (
                <li key={label} className="flex justify-between gap-2">
                  <span className="text-muted">{label}</span>
                  <span className="tabular font-medium">{n}</span>
                </li>
              ))}
            </ul>
            <p className="text-[13px] text-muted"><span className="font-medium text-ink">Merge</span> adds what is in the file and keeps everything you have. <span className="font-medium text-ink">Replace</span> deletes your current data first; if anything goes wrong, nothing changes.</p>
            <label className="mt-3 flex items-center gap-2 text-[13px]">
              <Checkbox checked={confirmReplace} onCheckedChange={setConfirmReplace} label="I understand Replace deletes my current data" />
              I understand Replace deletes my current data
            </label>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button onClick={() => setPreview(null)}>Cancel</Button>
              <Button variant="danger" disabled={busy || !confirmReplace} onClick={() => void importFile("replace")}>Replace everything</Button>
              <Button variant="primary" disabled={busy} onClick={() => void importFile("merge")}>Merge</Button>
            </div>
          </>
        ) : null}
      </Dialog>
    </Card>
  );
}

function AccountSection() {
  const readOnly = useReadOnly();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [keyPw, setKeyPw] = useState("");
  const [newKey, setNewKey] = useState<string | null>(null);
  const [deletePw, setDeletePw] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  return (
    <Card>
      <CardHeader title="Account and security" />
      {readOnly ? (
        <div className="flex flex-wrap items-center gap-3 px-4 pb-4">
          <p className="flex-1 text-[13px] text-muted">This shared demo account&apos;s password, recovery key and deletion are locked so every visitor can use it.</p>
          <Button onClick={() => void signOut("/demo")}><LogOut /> Sign out</Button>
        </div>
      ) : (
      <div className="space-y-5 px-4 pb-4">
        <form
          className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await authPost("change-password", { currentPassword: current, newPassword: next });
              setCurrent("");
              setNext("");
              toast.success("Password changed. Other devices have been signed out.");
            } catch (err) {
              toast.error((err as Error).message);
            }
          }}
        >
          <Field label="Current password"><Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
          <Field label="New password"><Input type="password" autoComplete="new-password" minLength={8} value={next} onChange={(e) => setNext(e.target.value)} /></Field>
          <Button type="submit" disabled={!current || next.length < 8}>Change password</Button>
        </form>
        <form
          className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const r = await authPost("new-recovery-key", { password: keyPw });
              setNewKey(r.recoveryKey ?? null);
              setKeyPw("");
            } catch (err) {
              toast.error((err as Error).message);
            }
          }}
        >
          <Field label="New recovery key" hint="Replaces your old key. Confirm with your password."><Input type="password" autoComplete="current-password" placeholder="Password" value={keyPw} onChange={(e) => setKeyPw(e.target.value)} /></Field>
          <Button type="submit" disabled={!keyPw}><KeyRound /> Generate</Button>
        </form>
        {newKey && (
          <div className="rounded-lg border border-line-strong bg-surface-2 px-3 py-2">
            <p className="text-xs text-muted">Save this now. It will not be shown again.</p>
            <code className="font-mono text-[13px]">{newKey}</code>
          </div>
        )}
        <div className="flex flex-wrap items-end gap-2 border-t border-line pt-4">
          <Button onClick={() => void signOut()}><LogOut /> Sign out</Button>
          <div className="ml-auto flex items-end gap-2">
            <Field label="Delete account"><Input type="password" autoComplete="current-password" placeholder="Password" className="w-40" value={deletePw} onChange={(e) => setDeletePw(e.target.value)} /></Field>
            <Button variant="danger" disabled={!deletePw} onClick={() => setConfirmDelete(true)}><Trash2 /> Delete</Button>
          </div>
        </div>
      </div>
      )}
      <Confirm
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete your account?"
        body="Your account and all of its data will be permanently deleted. This cannot be undone, so download a backup first if you may want it."
        confirmLabel="Delete account"
        onConfirm={async () => {
          try {
            await authPost("delete-account", { password: deletePw });
            await clearLocalData();
            location.assign("/register");
          } catch (err) {
            toast.error((err as Error).message);
          }
        }}
      />
    </Card>
  );
}

export default function SettingsPage() {
  const readOnly = useReadOnly();
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Settings" subtitle="Your profile, preferences and data." />
      {readOnly && (
        <p data-testid="settings-read-only" className="rounded-lg border border-line bg-surface-2/50 px-3 py-2 text-[13px] text-muted">
          You can look through every setting, but a shared demo account can&apos;t change them. Downloading a backup still works.
        </p>
      )}
      {/* A disabled fieldset disables every control inside it, however each one is built. The
          dimming applies only while it is disabled (a read-only demo account), and covers the
          controls that have no disabled look of their own: switches and colour swatches. */}
      <fieldset disabled={readOnly} data-testid="settings-fieldset" className="min-w-0 space-y-4 disabled:[&_button:disabled]:opacity-45 disabled:[&_input:disabled]:opacity-60 disabled:[&_button:disabled]:saturate-50">
        <ProfileSection />
        <AppearanceSection />
        <PreferencesSection />
        <NotificationSection />
        <OrganiseSection />
      </fieldset>
      <DataSection />
      <AccountSection />
    </div>
  );
}
