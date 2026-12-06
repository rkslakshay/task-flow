import {
  ArrowRight,
  BarChart3,
  CalendarClock,
  CalendarDays,
  Check,
  Command,
  Database,
  HardDrive,
  Keyboard,
  ListChecks,
  Lock,
  Monitor,
  Repeat,
  Server,
  Sparkles,
  Timer,
  WifiOff,
} from "lucide-react";
import { databaseUrl, isLocalDatabase } from "@/db";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Logo } from "@/components/icons";
import { PreviewTabs, type PreviewTab } from "@/components/landing/preview-tabs";
import { buttonStyles } from "@/components/styles";
import { getSessionUser } from "@/lib/server/auth";

export const metadata: Metadata = {
  title: { absolute: "TaskFlow — your work, habits, and goals in one local-first workspace" },
  description: "Tasks, calendar, Kanban, a smart day planner, focus sessions, habits, goals and analytics. Run it on your own computer or a server of your choice; it works offline and costs nothing to run.",
};

const FEATURES = [
  {
    icon: ListChecks,
    title: "Smart tasks",
    body: "Type “Call the bank tomorrow at 10am, high priority” and the date, time and priority fill themselves in. Subtasks, checklists, labels, estimates, reminders and repeating tasks included.",
  },
  {
    icon: CalendarDays,
    title: "Calendar and Kanban",
    body: "Month, week and day views with drag to reschedule, plus a board that moves work between To do, In progress, In review and Done.",
  },
  {
    icon: CalendarClock,
    title: "Smart Day Planner",
    body: "Ranks open work by deadline, priority and estimate, then fits it into your working hours. It only suggests: nothing changes until you apply it.",
  },
  {
    icon: Timer,
    title: "Focus and Pomodoro",
    body: "25-minute sessions with short and long breaks, or any custom length. Link a session to a task and see your focus time add up day by day.",
  },
  {
    icon: Repeat,
    title: "Habits and goals",
    body: "Daily or weekly habits with streaks and a calendar to correct past days. Goals with milestones that track the projects behind them.",
  },
  {
    icon: BarChart3,
    title: "Analytics",
    body: "Completion trends, streaks, on-time rate, estimates against actual time, focus hours and habit consistency, all computed from your own activity.",
  },
  {
    icon: WifiOff,
    title: "Offline-first",
    body: "Install it as an app. Without a connection everything keeps working; changes wait on the device and sync when the server is reachable again.",
  },
  {
    icon: Lock,
    title: "Local-first privacy",
    body: "Your data sits in one SQLite file on your own computer. No third-party services, no analytics trackers, and full backup and restore built in.",
  },
];

const EXTRAS = [
  { icon: Command, label: "Command palette (Ctrl K)" },
  { icon: Keyboard, label: "Keyboard shortcuts everywhere" },
  { icon: Sparkles, label: "Rule-based assistant" },
  { icon: Monitor, label: "Light and dark themes" },
];

const STEPS = [
  { title: "Organize", body: "Capture tasks in plain words, group them into projects, and label what matters." },
  { title: "Plan your day", body: "Let the Day Planner suggest an order that fits your hours, then apply it in one click." },
  { title: "Focus", body: "Start a timer on the task at hand. Sessions are logged automatically." },
  { title: "Track habits and goals", body: "Tick off daily routines and watch milestones move your bigger goals forward." },
  { title: "Review", body: "See what you finished, how your estimates held up, and where the time went." },
];

const PREVIEWS: PreviewTab[] = [
  { id: "tasks", label: "Tasks", src: "/screens/tasks.png", title: "Tasks", body: "Grouped lists with priorities, due dates, estimates and labels. Filter, sort, save views, and select several tasks to change at once.", persona: "Ben, a software developer" },
  { id: "calendar", label: "Calendar", src: "/screens/calendar.png", title: "Calendar", body: "Every dated task in a month, week or day view. Drag tasks to new days, or drop unscheduled ones from the side tray.", persona: "Chloe, a freelance designer" },
  { id: "board", label: "Board", src: "/screens/kanban.png", title: "Kanban board", body: "Four status columns with drag and drop by mouse, touch or keyboard. Subtasks and checklists show their progress on each card.", persona: "Ben, a software developer" },
  { id: "planner", label: "Day Planner", src: "/screens/day-planner.png", title: "Smart Day Planner", body: "A suggested schedule for today or tomorrow, with the reason each task was picked, a seven-day load forecast, and one-click handling of overdue work.", persona: "Daniel, a team lead" },
  { id: "focus", label: "Focus", src: "/screens/focus.png", title: "Focus timer", body: "Pomodoro cycles or custom sessions, linked to a task. The timer keeps running while you move around the app.", persona: "Aisha, a student" },
  { id: "habits", label: "Habits", src: "/screens/habits.png", title: "Habits", body: "Daily and weekly habits with current and longest streaks, and a month view where any past day can be corrected.", persona: "Elena, fitness and home life" },
  { id: "goals", label: "Goals", src: "/screens/goals.png", title: "Goals", body: "Long-term goals broken into milestones, with progress that also counts the tasks in linked projects.", persona: "Elena, fitness and home life" },
  { id: "analytics", label: "Analytics", src: "/screens/analytics.png", title: "Analytics", body: "Daily, weekly and monthly trends, focus time, habit consistency and estimate accuracy, computed live in the browser.", persona: "Ben, a software developer" },
];

const NAV = [
  { href: "#features", label: "Features" },
  { href: "#how", label: "How it works" },
  { href: "#preview", label: "Product tour" },
  { href: "#privacy", label: "Privacy" },
];

function SectionHeading({ eyebrow, title, body }: { eyebrow: string; title: string; body?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">{eyebrow}</p>
      <h2 className="mt-3 text-[28px] font-semibold leading-tight tracking-tight sm:text-4xl">{title}</h2>
      {body && <p className="mt-4 text-[15px] leading-relaxed text-muted">{body}</p>}
    </div>
  );
}

export default async function WelcomePage() {
  const signedIn = !!(await getSessionUser());
  // A copy backed by a remote database (e.g. Turso on Vercel) keeps accounts on its server, not on
  // the visitor's computer, so the claims about where data lives follow the running mode.
  const hosted = !isLocalDatabase(databaseUrl());
  return (
    <div className="min-h-dvh overflow-x-clip">
      <a href="#top" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface-3 focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-line bg-bg/80 backdrop-blur-md">
        <nav aria-label="Main" className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <Link href="/welcome" className="flex items-center gap-2 font-semibold tracking-tight">
            <Logo className="size-7" />
            TaskFlow
          </Link>
          <ul className="hidden items-center gap-5 text-[13px] text-muted md:flex">
            {NAV.map((n) => (
              <li key={n.href}>
                <a href={n.href} className="transition-colors hover:text-ink">{n.label}</a>
              </li>
            ))}
          </ul>
          <div className="ml-auto flex items-center gap-2">
            {signedIn ? (
              <Link href="/" className={buttonStyles({ variant: "primary", size: "sm" })}>Open TaskFlow</Link>
            ) : (
              <>
                <Link href="/login" className={buttonStyles({ variant: "ghost", size: "sm" })}>Sign in</Link>
                <Link href="/demo" className={buttonStyles({ variant: "primary", size: "sm" })}>Try the demo</Link>
              </>
            )}
          </div>
        </nav>
      </header>

      <main id="top">
        {/* Hero */}
        <section className="relative px-4 pb-16 pt-16 sm:px-6 sm:pt-24">
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[560px]" style={{ background: "radial-gradient(55% 70% at 50% 0%, var(--glow), transparent 75%)" }} />
          <div className="relative mx-auto max-w-4xl text-center">
            <p className="inline-flex items-center gap-2 rounded-full border border-line-strong bg-surface/70 px-3 py-1 text-xs text-muted">
              <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
              Local-first · Works offline · Costs nothing to run
            </p>
            <h1 className="mt-6 text-balance text-[40px] font-semibold leading-[1.05] tracking-tight sm:text-6xl">
              Your work, habits, and goals.
              <span className="mt-1 block font-display text-[44px] font-normal italic text-accent sm:text-[68px]">Finally in sync.</span>
            </h1>
            <p className="mx-auto mt-6 max-w-xl text-[16px] leading-relaxed text-muted">
              TaskFlow brings tasks, a calendar, a Kanban board, a smart day planner, focus sessions, habits and goals into one calm workspace {hosted ? "that you can use right here or run on your own computer." : "that runs on your own computer."}
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link href="/demo" className={buttonStyles({ variant: "primary", size: "lg" })}>
                Explore the demo <ArrowRight />
              </Link>
              <a href="#features" className={buttonStyles({ variant: "secondary", size: "lg" })}>
                View features
              </a>
            </div>
          </div>
          <figure className="relative mx-auto mt-14 max-w-5xl">
            <div aria-hidden="true" className="absolute -inset-x-10 -top-10 bottom-1/3 rounded-[40px] opacity-70 blur-3xl" style={{ background: "radial-gradient(50% 50% at 50% 50%, var(--glow), transparent)" }} />
            <div className="relative overflow-hidden rounded-xl border border-line-strong bg-surface shadow-float sm:rounded-2xl">
              <div className="flex h-8 items-center gap-1.5 border-b border-line bg-surface-2 px-3" aria-hidden="true">
                <span className="size-2.5 rounded-full bg-surface-3" />
                <span className="size-2.5 rounded-full bg-surface-3" />
                <span className="size-2.5 rounded-full bg-surface-3" />
              </div>
              <Image src="/screens/dashboard.png" alt="The TaskFlow dashboard: quick capture, today's progress, prioritised tasks, a completion chart and habits" width={1440} height={900} priority sizes="(min-width: 1024px) 1024px, 100vw" className="h-auto w-full" />
            </div>
            <figcaption className="mt-3 text-center text-xs text-faint">The real dashboard, signed in as a demo account.</figcaption>
          </figure>
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-16 px-4 py-20 sm:px-6">
          <SectionHeading eyebrow="Features" title="Everything a productive week needs" body="Eight connected areas that share one set of tasks, so planning, doing and reviewing never drift apart." />
          <ul className="mx-auto mt-12 grid max-w-6xl gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (hosted && f.title === "Local-first privacy" ? { ...f, title: "Private by default", body: "On this hosted copy your account is kept in the server's SQLite database, and your browser keeps an offline copy. No analytics or trackers, and you can download or restore your own backup at any time." } : f)).map((f) => (
              <li key={f.title} className="card-sheen rounded-xl border border-line p-5">
                <span className="flex size-9 items-center justify-center rounded-lg bg-accent/12 text-accent">
                  <f.icon className="size-[18px]" aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-[15px] font-semibold">{f.title}</h3>
                <p className="mt-2 text-[13px] leading-relaxed text-muted">{f.body}</p>
              </li>
            ))}
          </ul>
          <ul className="mx-auto mt-6 flex max-w-6xl flex-wrap justify-center gap-2">
            {EXTRAS.map((e) => (
              <li key={e.label} className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-xs text-muted">
                <e.icon className="size-3.5" aria-hidden="true" />
                {e.label}
              </li>
            ))}
          </ul>
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-16 border-y border-line bg-surface/40 px-4 py-20 sm:px-6">
          <SectionHeading eyebrow="How it works" title="From a messy list to a finished day" />
          <ol className="mx-auto mt-12 grid max-w-6xl gap-4 md:grid-cols-5">
            {STEPS.map((s, i) => (
              <li key={s.title} className="relative rounded-xl border border-line bg-bg p-5">
                <span className="font-mono text-xs text-accent">0{i + 1}</span>
                <h3 className="mt-2 text-[15px] font-semibold">{s.title}</h3>
                <p className="mt-2 text-[13px] leading-relaxed text-muted">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Product tour */}
        <section id="preview" className="scroll-mt-16 px-4 py-20 sm:px-6">
          <SectionHeading eyebrow="Product tour" title="See the real thing" body="Every image below is a screenshot of the running app, using the included demo accounts." />
          <div className="mx-auto mt-10 max-w-6xl">
            <PreviewTabs tabs={PREVIEWS} />
          </div>
        </section>

        {/* Privacy and architecture */}
        <section id="privacy" className="scroll-mt-16 border-y border-line bg-surface/40 px-4 py-20 sm:px-6">
          <div className="mx-auto grid max-w-6xl items-start gap-12 lg:grid-cols-2">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">Privacy and architecture</p>
              <h2 className="mt-3 text-[28px] font-semibold leading-tight tracking-tight sm:text-4xl">{hosted ? "Where your data lives" : "Your data stays on your machine"}</h2>
              <p className="mt-4 text-[15px] leading-relaxed text-muted">
                {hosted
                  ? "This copy of TaskFlow runs on a server with a hosted SQLite database, and your browser keeps a local copy so the app opens instantly and keeps working offline. You can also run TaskFlow yourself, entirely on your own computer."
                  : "TaskFlow is a Next.js app you run yourself. The server and its database live on your computer, and the browser keeps a local copy so the app opens instantly and keeps working offline."}
              </p>
              <ul className="mt-6 space-y-3 text-[14px]">
                {[
                  hosted ? "Each account can download and restore its own backup in Settings. Run locally, everything lives in one SQLite file." : "One SQLite file holds everything, and backups are one command or one click.",
                  "The Day Planner, priorities and assistant are deterministic rules that run locally. No AI service, no API keys.",
                  hosted ? "No third-party scripts or trackers." : "No third-party scripts, trackers or paid services. Running it costs nothing.",
                  "Passwords are hashed with scrypt; sessions are HttpOnly cookies stored as hashes.",
                ].map((t) => (
                  <li key={t} className="flex gap-3">
                    <Check className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
                    <span className="text-muted">{t}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-8 rounded-xl border border-line bg-bg p-4">
                <h3 className="text-[13px] font-medium">What it does not do</h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
                  {hosted
                    ? "There is no sharing or collaboration between accounts, TaskFlow does not encrypt your data itself, and password resets use a recovery key because TaskFlow never sends email."
                    : "There is no cloud sync between computers unless you host the server somewhere yourself, the database file is not encrypted, and password resets use a recovery key because TaskFlow never sends email."}
                </p>
              </div>
            </div>
            <figure aria-label="How data moves through TaskFlow" className="rounded-2xl border border-line bg-bg p-5 sm:p-6">
              {[
                { icon: Monitor, title: "Your browser", body: "React interface, with an offline copy of your data in IndexedDB and a queue of changes not yet saved." },
                { icon: Server, title: hosted ? "TaskFlow server" : "TaskFlow server, on your computer", body: "Checks who you are, validates every change, and applies it in a transaction." },
                hosted
                  ? { icon: Database, title: "Hosted SQLite database", body: "Accounts live in the server's database. Each account can download its own backup from Settings." }
                  : { icon: Database, title: "SQLite database", body: "A single file, data/taskflow.db. Copy it, back it up, or restore it at any time." },
              ].map((b, i, all) => (
                <div key={b.title}>
                  <div className="flex gap-4 rounded-xl border border-line bg-surface p-4">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent/12 text-accent">
                      <b.icon className="size-[18px]" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-[14px] font-medium">{b.title}</p>
                      <p className="mt-1 text-[13px] leading-relaxed text-muted">{b.body}</p>
                    </div>
                  </div>
                  {i < all.length - 1 && (
                    <div className="flex items-center gap-3 py-2 pl-[34px] text-xs text-faint" aria-hidden="true">
                      <span className="h-6 w-px bg-line-strong" />
                      {i === 0 ? "Changes sent as validated commands" : "Each change saved in one transaction"}
                    </div>
                  )}
                </div>
              ))}
              <p className="mt-4 flex items-center gap-2 text-xs text-faint">
                <HardDrive className="size-3.5" aria-hidden="true" />
                {hosted ? "Your browser talks only to this server; nothing else is loaded or contacted." : "Everything above runs on one computer."}
              </p>
            </figure>
          </div>
        </section>

        {/* Final call to action */}
        <section className="px-4 py-24 text-center sm:px-6">
          <h2 className="mx-auto max-w-3xl text-balance text-[30px] font-semibold leading-tight tracking-tight sm:text-[44px]">
            Try it with a week of work <span className="font-display font-normal italic text-accent">already in it.</span>
          </h2>
          <p className="mx-auto mt-4 max-w-lg text-[15px] text-muted">Five demo accounts, from a student to a team lead, each with their own projects, habits, focus history and goals.</p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href="/demo" className={buttonStyles({ variant: "primary", size: "lg" })}>
              Explore the demo <ArrowRight />
            </Link>
            <Link href="/register" className={buttonStyles({ variant: "secondary", size: "lg" })}>
              Create your own account
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-line px-4 py-8 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 text-[13px] text-faint sm:flex-row">
          <p className="flex items-center gap-2">
            <Logo className="size-5" /> TaskFlow · a local-first productivity workspace
          </p>
          <nav aria-label="Footer" className="flex gap-5">
            <Link href="/demo" className="hover:text-ink">Demo</Link>
            <Link href="/login" className="hover:text-ink">Sign in</Link>
            <Link href="/register" className="hover:text-ink">Create account</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
