"use client";

import { CloudOff, Bell, Check, Keyboard, Loader2, Menu as MenuIcon, PanelLeft, Plus, RefreshCw, Search, Settings as SettingsIcon, Timer, Pause, Play, LogOut, Sun, Moon, Users } from "lucide-react";
import { isDemoEmail } from "@/lib/demo-accounts";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { QuickAddDialog } from "@/components/tasks/smart-capture";
import { TaskDialog } from "@/components/tasks/task-dialog";
import { Button, cn, Dialog, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Tip, TooltipProvider } from "@/components/ui";
import { EntityIcon, Logo } from "@/components/icons";
import { secondsLeft, useFocus } from "@/lib/client/focus-store";
import { deliver } from "@/lib/client/notify";
import { clearLocalData, dispatch, refresh, startSync, useData, useReadOnly, useStore } from "@/lib/client/store";
import { useUI } from "@/lib/client/ui-store";
import { todayKey } from "@/lib/dates";
import { computeAlerts } from "@/lib/notifications";
import { CommandPalette, ShortcutsDialog, useGlobalShortcuts } from "./command-palette";
import { ALL_NAV, isActive, NAV_GROW, NAV_MAIN, NAV_OTHER, type NavItem } from "./nav";

export function applyTheme(theme: string, accent: string) {
  try {
    localStorage.setItem("tf-theme", theme);
    localStorage.setItem("tf-accent", accent);
  } catch {}
  const resolved = theme === "system" ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : theme;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.accent = accent;
}

export async function signOut(to = "/login") {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  await clearLocalData();
  try {
    localStorage.removeItem("tf-theme");
    localStorage.removeItem("tf-accent");
  } catch {}
  location.assign(to);
}

function Splash() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <Logo className="size-9 animate-pulse" />
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const loaded = useStore((s) => s.loaded);
  const hasView = useStore((s) => s.view !== null);
  const loadError = useStore((s) => s.loadError);

  useEffect(() => {
    void startSync();
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
      // Signing out empties the page cache, so each signed-in start tops it back up,
      // once this page has finished loading.
      const warm = () => void navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage({ type: "WARM_SHELL" }));
      if (document.readyState === "complete") setTimeout(warm, 1000);
      else window.addEventListener("load", () => setTimeout(warm, 1000), { once: true });
    }
    try {
      if (localStorage.getItem("taskflow:sidebar") === "1") useUI.setState({ sidebarCollapsed: true });
    } catch {}
  }, []);

  if (!hasView) {
    if (loaded && loadError) {
      return (
        <div className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">
          <CloudOff className="size-7 text-muted" />
          <p className="font-medium">TaskFlow could not load your data</p>
          <p className="max-w-sm text-[13px] text-muted">The server is unreachable and nothing has been saved on this device yet. Connect once and TaskFlow will work offline from then on.</p>
          <Button onClick={() => void refresh()}><RefreshCw /> Try again</Button>
        </div>
      );
    }
    return <Splash />;
  }
  return <Workspace>{children}</Workspace>;
}

function Workspace({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const collapsed = useUI((s) => s.sidebarCollapsed);
  const settings = useData((d) => d.user.settings);

  useEffect(() => {
    applyTheme(settings.theme, settings.accent);
    if (settings.theme !== "system") return;
    // "System" follows the OS as it changes, such as an automatic switch at sunset.
    const query = matchMedia("(prefers-color-scheme: light)");
    const onChange = () => applyTheme("system", settings.accent);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [settings.theme, settings.accent]);

  // Left open past midnight, screens must move on to the new day.
  const [today, setToday] = useState(() => todayKey());
  useEffect(() => {
    const timer = setInterval(() => setToday(todayKey()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const current = ALL_NAV.find((n) => isActive(pathname, n.href));
    document.title = current ? `${current.label} · TaskFlow` : "TaskFlow";
  }, [pathname]);

  // Deep links such as /tasks?task=<id> from notifications open the task straight away.
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("task");
    if (id) useUI.getState().openTask(id);
  }, [pathname]);

  useGlobalShortcuts();

  return (
    <TooltipProvider>
      <a href="#main" className="fixed top-2 left-2 z-[80] -translate-y-20 rounded-lg bg-accent px-3 py-2 text-[13px] font-medium text-accent-fg focus:translate-y-0">Skip to content</a>
      <div className="flex h-dvh overflow-hidden">
        <Sidebar collapsed={collapsed} />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar />
          <ReadOnlyBanner />
          <main className="relative min-h-0 flex-1 overflow-y-auto" id="main" tabIndex={-1}>
            <div className="page-glow" />
            <div className="anim-in relative mx-auto w-full max-w-6xl px-4 pt-5 pb-8 sm:px-6 lg:pb-10" key={`${pathname}:${today}`}>
              {children}
            </div>
          </main>
          <MobileNav />
        </div>
      </div>
      <TaskDialog />
      <QuickAddDialog />
      <CommandPalette />
      <ShortcutsDialog />
      <Engines />
    </TooltipProvider>
  );
}

function NavLink({ item, collapsed, badge, onNavigate }: { item: NavItem; collapsed: boolean; badge?: number; onNavigate?: () => void }) {
  const pathname = usePathname();
  const active = isActive(pathname, item.href);
  const link = (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-colors",
        active ? "relative bg-surface-3 font-medium text-ink before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-accent-strong" : "text-muted hover:bg-surface-2 hover:text-ink",
        collapsed && "justify-center px-0",
      )}
    >
      <item.icon className={cn("size-4 shrink-0", active && "text-accent")} />
      {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
      {!collapsed && badge ? <span className="tabular text-xs text-faint">{badge}</span> : null}
    </Link>
  );
  return collapsed ? <Tip side="right" label={item.label}>{link}</Tip> : link;
}

function Sidebar({ collapsed }: { collapsed: boolean }) {
  const inboxCount = useData((d) => d.tasks.filter((t) => t.inbox && !t.parentId && !t.archivedAt && t.status !== "done").length);
  const openCount = useData((d) => d.tasks.filter((t) => !t.parentId && !t.archivedAt && t.status !== "done").length);
  const allProjects = useData((d) => d.projects);
  const projects = useMemo(() => allProjects.filter((p) => !p.archivedAt).slice(0, 6), [allProjects]);
  const pathname = usePathname();
  return (
    <aside className={cn("hidden shrink-0 flex-col border-r border-line bg-surface/50 transition-[width] duration-200 lg:flex", collapsed ? "w-14" : "w-56")}>
      <div className={cn("flex h-13 items-center gap-2 px-3.5", collapsed && "justify-center px-0")}>
        <Logo className="size-6 shrink-0" />
        {!collapsed && <span className="font-semibold tracking-tight">TaskFlow</span>}
      </div>
      <nav aria-label="Main" className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 pb-3">
        <div className="space-y-px">
          {NAV_MAIN.map((n) => (
            <NavLink key={n.href} item={n} collapsed={collapsed} badge={n.href === "/inbox" ? inboxCount : n.href === "/tasks" ? openCount : undefined} />
          ))}
        </div>
        <div className="space-y-px">
          {!collapsed && <p className="px-2.5 pb-1 text-[11px] font-medium text-faint">Grow</p>}
          {NAV_GROW.map((n) => (
            <NavLink key={n.href} item={n} collapsed={collapsed} />
          ))}
        </div>
        {!collapsed && projects.length > 0 && (
          <div className="space-y-px">
            <p className="px-2.5 pb-1 text-[11px] font-medium text-faint">Projects</p>
            {projects.map((p) => (
              <Link
                key={p.id}
                href={`/projects/${p.id}`}
                className={cn("flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-colors hover:bg-surface-2 hover:text-ink", pathname === `/projects/${p.id}` ? "bg-surface-3 text-ink" : "text-muted")}
              >
                <EntityIcon name={p.icon} className="size-3.5 shrink-0" style={{ color: p.color }} />
                <span className="truncate">{p.name}</span>
              </Link>
            ))}
          </div>
        )}
      </nav>
      <div className="space-y-px border-t border-line p-2">
        <NavLink item={NAV_OTHER[1]} collapsed={collapsed} />
      </div>
    </aside>
  );
}

function SyncIndicator() {
  const sync = useStore((s) => s.sync);
  const pendingCount = useStore((s) => s.pending.length);
  // data-saved: the device copy is up to date, so even an offline reload reopens exactly this.
  const saved = useStore((s) => s.saved);
  if (sync === "synced") {
    return (
      <Tip label="All changes saved">
        <span data-testid="sync-status" data-state="synced" data-saved={saved} className="hidden size-8 items-center justify-center text-faint sm:flex"><Check className="size-3.5" /></span>
      </Tip>
    );
  }
  if (sync === "offline") {
    return (
      <Tip label={pendingCount ? `Offline. ${pendingCount} change${pendingCount === 1 ? "" : "s"} will sync when you reconnect.` : "Offline. Your changes are saved on this device."}>
        <span data-testid="sync-status" data-state="offline" data-saved={saved} className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-warning">
          <CloudOff className="size-3.5" />
          <span className="tabular">{pendingCount || "Offline"}</span>
        </span>
      </Tip>
    );
  }
  return (
    <Tip label="Saving">
      <span data-testid="sync-status" data-state="syncing" data-saved={saved} className="flex size-8 items-center justify-center text-faint"><Loader2 className="size-3.5 animate-spin" /></span>
    </Tip>
  );
}

function FocusPill() {
  const running = useFocus((s) => s.running);
  const remaining = useFocus((s) => s.remaining);
  const mode = useFocus((s) => s.mode);
  const planned = useFocus((s) => s.planned);
  useFocus((s) => s.tick);
  const left = secondsLeft(useFocus.getState());
  const active = running || remaining !== planned;
  const pathname = usePathname();
  if (!active || pathname === "/focus") return null;
  return (
    <div className="flex h-8 items-center gap-0.5 rounded-lg border border-line bg-surface-2 pr-0.5 pl-2">
      <Link href="/focus" className="flex items-center gap-1.5 text-xs">
        <Timer className={cn("size-3.5", mode === "work" ? "text-accent" : "text-break")} />
        <span className="tabular font-medium">{String(Math.floor(left / 60)).padStart(2, "0")}:{String(left % 60).padStart(2, "0")}</span>
      </Link>
      <Button variant="ghost" size="iconSm" aria-label={running ? "Pause timer" : "Resume timer"} onClick={() => (running ? useFocus.getState().pause() : useFocus.getState().start())}>
        {running ? <Pause /> : <Play />}
      </Button>
    </div>
  );
}

function ProfileMenu() {
  const user = useData((d) => d.user);
  const router = useRouter();
  const dark = user.settings.theme !== "light";
  const initials = user.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <Menu>
      <MenuTrigger asChild>
        <button aria-label={`${initials}, account menu`} className="flex size-8 items-center justify-center rounded-full bg-surface-3 text-[11px] font-semibold text-ink ring-1 ring-line-strong transition hover:ring-accent">
          {initials}
        </button>
      </MenuTrigger>
      <MenuContent>
        <div className="px-2.5 py-1.5">
          <p className="truncate text-[13px] font-medium">{user.name}</p>
          <p className="truncate text-xs text-faint">{user.email}</p>
          {isDemoEmail(user.email) && <p className="mt-1 w-fit rounded bg-accent/12 px-1.5 py-0.5 text-[11px] font-medium text-accent">Shared demo account</p>}
        </div>
        <MenuSeparator />
        <MenuItem onSelect={() => router.push("/settings")}><SettingsIcon /> Settings</MenuItem>
        <MenuItem onSelect={() => useUI.getState().setShortcutsOpen(true)}><Keyboard /> Keyboard shortcuts</MenuItem>
        {/* The theme is an account setting, which a read-only demo account can't save. */}
        {!user.readOnly && (
          <MenuItem onSelect={() => dispatch({ type: "settings.update", settings: { theme: dark ? "light" : "dark" } })}>
            {dark ? <Sun /> : <Moon />} {dark ? "Light mode" : "Dark mode"}
          </MenuItem>
        )}
        <MenuSeparator />
        {isDemoEmail(user.email) && <MenuItem onSelect={() => void signOut("/demo")}><Users /> Switch demo account</MenuItem>}
        <MenuItem onSelect={() => void signOut()}><LogOut /> Sign out</MenuItem>
      </MenuContent>
    </Menu>
  );
}

/** Shown on every screen of a shared demo account, so nobody expects their changes to be kept. */
function ReadOnlyBanner() {
  const readOnly = useReadOnly();
  if (!readOnly) return null;
  return (
    <div role="status" data-testid="read-only-banner" className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-line bg-accent/10 px-3 py-1.5 text-[12.5px] text-ink sm:px-4">
      {/* The darker accent shade: plain accent text falls short of 4.5:1 on this tinted strip in the light theme. */}
      <span className="font-medium text-accent-hover">Read-only demo</span>
      <span className="text-muted">Explore everything freely: this account is shared, so changes aren&apos;t saved.</span>
      <button onClick={() => void signOut("/demo")} className="font-medium text-accent-hover underline underline-offset-2 hover:decoration-2">Switch persona</button>
    </div>
  );
}

function TopBar() {
  const unread = useData((d) => d.notifications.filter((n) => !n.readAt && !n.dismissedAt).length);
  const readOnly = useReadOnly();
  const toggleSidebar = useUI((s) => s.toggleSidebar);
  return (
    <header className="flex h-13 shrink-0 items-center gap-2 border-b border-line bg-bg/80 px-3 backdrop-blur sm:px-4">
      <Button variant="ghost" size="icon" className="hidden lg:inline-flex" aria-label="Toggle sidebar" onClick={toggleSidebar}>
        <PanelLeft />
      </Button>
      <Link href="/" className="lg:hidden" aria-label="Dashboard"><Logo className="size-6" /></Link>
      <button
        onClick={() => useUI.getState().setCommandOpen(true)}
        className="flex h-8 min-w-0 max-w-sm flex-1 items-center gap-2 rounded-lg border border-line bg-surface-2/50 px-2.5 text-[13px] text-faint transition-colors hover:border-line-strong"
      >
        <Search className="size-3.5 shrink-0" />
        <span className="truncate">Search or run a command</span>
        <kbd className="ml-auto hidden rounded border border-line px-1 font-mono text-[10px] sm:block">Ctrl K</kbd>
      </button>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <FocusPill />
        <SyncIndicator />
        <Tip label="Notifications">
          <Link href="/notifications" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`} className="relative flex size-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-ink">
            <Bell className="size-4" />
            {unread > 0 && <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-accent ring-2 ring-bg" />}
          </Link>
        </Tip>
        {!readOnly && (
          <Button variant="primary" size="md" className="hidden sm:inline-flex" onClick={() => useUI.getState().openQuickAdd()}>
            <Plus /> New task
          </Button>
        )}
        <ProfileMenu />
      </div>
    </header>
  );
}

function MobileNav() {
  const [more, setMore] = useState(false);
  const pathname = usePathname();
  const readOnly = useReadOnly();
  // A shared demo account has no add button: its slot shows another screen instead.
  const items = [NAV_MAIN[0], NAV_MAIN[2], readOnly ? NAV_MAIN[1] : null, NAV_MAIN[3]];
  const moreItems = [NAV_MAIN[1], NAV_MAIN[4], NAV_MAIN[5], ...NAV_GROW, ...NAV_OTHER];
  return (
    <>
      <nav aria-label="Mobile" className="safe-bottom shrink-0 border-t border-line bg-surface/95 backdrop-blur lg:hidden">
        <div className="grid h-14 grid-cols-5">
          {items.map((n) =>
            n ? (
              <Link key={n.href} href={n.href} aria-current={isActive(pathname, n.href) ? "page" : undefined} className={cn("flex flex-col items-center justify-center gap-0.5 text-[10px]", isActive(pathname, n.href) ? "text-accent" : "text-muted")}>
                <n.icon className="size-5" />
                {n.label}
              </Link>
            ) : (
              <div key="add" className="flex items-center justify-center">
                <button aria-label="New task" onClick={() => useUI.getState().openQuickAdd()} className="flex size-11 items-center justify-center rounded-full bg-accent text-accent-fg shadow-float active:scale-95">
                  <Plus className="size-5" />
                </button>
              </div>
            ),
          )}
          <button onClick={() => setMore(true)} className={cn("flex flex-col items-center justify-center gap-0.5 text-[10px]", moreItems.some((n) => isActive(pathname, n.href)) ? "text-accent" : "text-muted")}>
            <MenuIcon className="size-5" />
            More
          </button>
        </div>
      </nav>
      <Dialog open={more} onOpenChange={setMore} title="Menu">
        <div className="grid grid-cols-3 gap-2 pb-3">
          {moreItems.map((n) => (
            <Link key={n.href} href={n.href} onClick={() => setMore(false)} className={cn("flex flex-col items-center gap-1.5 rounded-xl border border-line px-1 py-3 text-xs", isActive(pathname, n.href) ? "bg-surface-3 text-ink" : "bg-surface-2/50 text-muted")}>
              <n.icon className="size-5" />
              {n.label}
            </Link>
          ))}
        </div>
      </Dialog>
    </>
  );
}

/** Background duties that run while the app is open: timer completion and notification rules. */
function Engines() {
  useEffect(() => {
    useFocus.getState().init();
    const timer = setInterval(() => useFocus.getState().check(), 1000);
    const run = () => {
      const view = useStore.getState().view;
      if (!view) return;
      for (const alert of computeAlerts(view, Date.now(), todayKey())) deliver(alert);
    };
    const first = setTimeout(run, 2000);
    const rules = setInterval(run, 30000);
    return () => {
      clearInterval(timer);
      clearInterval(rules);
      clearTimeout(first);
    };
  }, []);
  return null;
}
