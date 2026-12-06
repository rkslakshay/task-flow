# Demo guide

TaskFlow ships with five optional demo accounts. Each is an ordinary, separate account with weeks of history: projects, open and completed tasks, habits with streaks, focus sessions and a goal. Dates are generated relative to the day you seed, so "today", "overdue" and "this week" always look current.

## Setting up

```bash
npm install
```

```bash
npm run build
```

```bash
npm run db:seed
```

```bash
npm start
```

Open <http://localhost:3000>. The landing page's **Explore the demo** button leads to <http://localhost:3000/demo>.

- One-click entry works in **local demo mode**, which is on by default only when the app is opened at `localhost`, `127.0.0.1` or `::1`. `TASKFLOW_DEMO_MODE=on` enables it everywhere and `TASKFLOW_DEMO_MODE=off` disables it (see [ARCHITECTURE.md](ARCHITECTURE.md#local-demo-mode)).
- Every demo account also accepts the password `taskflow-demo` on the normal sign-in page. Treat these accounts as public.
- To go back to the picker from inside the app: account menu (your initials, top right) → **Switch demo account**. This signs out and clears the browser's cached data first.
- The demo accounts are **read-only** (below). To try editing, create an account of your own: on a local install, **Sign in → Create account** works without an invite code.
- `npm run db:seed` recreates the five demo accounts from scratch, with dates relative to the new day. No other account is touched.

## Shared accounts, and the demo on a public server

The five personas are **shared demo accounts**, not private ones:

- **Read-only.** Visitors can open every screen, search, filter, read analytics and download a backup, but nothing is saved: the server refuses every change (tasks, projects, habits, goals, focus sessions, settings, imports and restores, password, email, deletion) with 403, whether it comes from the interface or a direct API call. A banner on every screen says so, and buttons that would only fail are hidden or disabled. So every visitor sees the same seeded data, and nobody can deface it.
- Different personas never see each other's data.
- Their password is public by design. Failed password guesses don't lock them (guesses are still limited per address).
- Re-seeding refreshes their dates (locally: `npm run db:seed`; on a deployed copy: see [DATABASE_SETUP.md](DATABASE_SETUP.md#seeding-the-demo-accounts)).

On a deployed copy, one-click demo entry is **off** unless the server sets `TASKFLOW_DEMO_MODE=on`, and sign-ups need an invite code (`TASKFLOW_REGISTRATION_INVITE_CODE`). Friends who want private data create their own account with that code. See [DEPLOYMENT.md](DEPLOYMENT.md#sharing-with-friends).

## The personas

### Aisha Khan, student

Balancing a database course, a final year project and café shifts.

- **Focus:** a fortnight of Pomodoro history, much of it linked to coursework, and the daily focus chart.
- **Goals:** "Graduate with first-class honours", with milestones and a linked project.
- **Tasks:** a lecture-notes review that repeats on Monday, Wednesday and Friday; a literature review with a checklist.

### Ben Carter, software developer

Shipping version 2.0 of a mobile app while reviewing his team's code.

- **Board:** release work spread across To do, In progress and In review.
- **Analytics:** daily, weekly and monthly completion trends, on-time rate, estimates against actual time.
- **Day Planner:** an overdue bug, and the plan the planner proposes for today.

### Chloe Martin, freelance designer

Running a bakery rebrand, her portfolio refresh and the business admin.

- **Calendar:** client deadlines across the month, in Month and Week views.
- **Unscheduled tray:** tasks with no date yet, listed beside the calendar.
- **Projects:** progress and deadlines for each client.

### Daniel Okafor, team lead

Planning next quarter, hiring two engineers and running 1:1s.

- **Day Planner:** a crowded day with a fixed meeting, high-priority work and something that does not fit, each with the reason it was picked.
- **Goals:** "Grow the team to 8 engineers", two milestones in.
- **Assistant:** ask "Am I overloaded?" or "Plan my day".

### Elena Rossi, fitness and home life

Training for a marathon, renovating a kitchen and learning Spanish.

- **Habits:** four habits, daily and weekly, with current and longest streaks and their calendars.
- **Goals:** "Run a marathon under 4 hours", ending with race day.
- **Analytics:** habit consistency next to task trends.

## A five-minute demo script

A route through the app for an interview or a screen share. Each step names what to say. The demo personas are read-only, so steps 3 to 7, which change data, use **an account of your own** (create it beforehand on your local install: **Sign in → Create account**), signed in in a second browser window.

1. **Landing page (30 s).** Open <http://localhost:3000>. "TaskFlow is a local-first productivity app. Everything you see here is a real screenshot; it runs on this laptop with a SQLite file, no cloud and no paid services."
2. **Pick a persona (15 s).** **Explore the demo** → **Open as Ben**. "Five read-only demo accounts with weeks of history. One click locally, and the shared password is never shown on a page." Show the board and analytics, then switch to your own account's window.
3. **Capture in plain words (45 s).** On the dashboard, type `Renew passport tomorrow at 4pm, high priority #Home` in quick capture. "The parser fills in date, time, priority and project. No AI: these are deterministic rules with unit tests."
4. **Board and calendar (45 s).** Board: drag a card from In progress to In review. Calendar: drag a task to another day. "Every change is a command, applied instantly in the browser, queued on the device and confirmed by the server in a transaction."
5. **Day Planner (45 s).** "It ranks work by deadline, priority and estimate, fits it into working hours, and explains each choice. It only suggests; nothing changes until I apply it." Click **Apply**, then undo from the toast.
6. **Focus and habits (30 s).** Start a focus session linked to a task; move to another page and point out the timer still running in the header. Tick a habit.
7. **Offline (45 s).** Open the browser's developer tools, set the network to Offline, complete a task and reload. "It still opens and still edits. The change is queued and syncs when the server is back." Go back online and watch the sync indicator turn to a tick.
8. **Isolation (30 s).** Account menu → **Switch demo account** → **Open as Elena**. "Different account, different data. Switching clears the browser's cached copy, and an end-to-end test checks that nothing leaks between personas."
9. **Close (15 s).** "Tests run on Chromium, Firefox and WebKit, including accessibility checks with axe. The trade-offs, such as last-write-wins and no cloud sync, are written up in the architecture document."

## Regenerating the screenshots

All 15 images in `portfolio/screenshots/`, and the nine landing page images in `public/screens/`, come from the running app with one command:

```bash
npm run build
```

```bash
npm run screenshots
```

Each run:

- creates its own temporary folder outside the repository, and seeds a brand-new SQLite database there with the five demo personas;
- never opens, seeds or deletes `data/taskflow.db`, `data/portfolio.db` or anything in `backups/`, and refuses to start if its database would be anywhere but its own temporary folder (or anywhere in the repository);
- starts its own production server on a free port, without any `DATABASE_*` or Turso settings from the environment, and checks the server's log to confirm which database it opened;
- captures 1440×900 screenshots (the phone view at 390×844, 2×), copies the nine marked below to `public/screens/`, and captures the landing page last so its hero shows the new dashboard image;
- stops only the server it started, and deletes its temporary folder, whether it succeeds or fails.

Every process it starts runs on UTC at 10:00 today, so the greeting, overdue counts, focus totals and the Day Planner don't depend on when you run it. The date is still the real one, so day names and dates change from day to day. The Day Planner is captured on its Tomorrow tab, a full working day shown as a preview.

Pass part of a file name to capture only some, for example `npm run screenshots -- calendar`. A partial run that includes `01-landing` but not the dashboard embeds the dashboard image already in `public/screens/`.

| File | Shows | Account | Also in `public/screens/` |
| --- | --- | --- | --- |
| `01-landing.png` | Landing page hero | Signed out | |
| `02-demo-selection.png` | Demo account picker | Signed out | |
| `03-dashboard.png` | Dashboard | Ben | `dashboard.png` |
| `04-tasks.png` | Task list | Ben | `tasks.png` |
| `05-calendar.png` | Calendar, month view | Chloe | `calendar.png` |
| `06-kanban.png` | Kanban board | Ben | `kanban.png` |
| `07-day-planner.png` | Smart Day Planner, Tomorrow preview | Daniel | `day-planner.png` |
| `08-focus.png` | Focus timer and history | Aisha | `focus.png` |
| `09-habits.png` | Habits and streaks | Elena | `habits.png` |
| `10-goals.png` | Goals and milestones | Elena | `goals.png` |
| `11-analytics.png` | Analytics | Ben | `analytics.png` |
| `12-mobile-dashboard.png` | Dashboard on a phone | Elena | |
| `13-first-run-onboarding.png` | First-run checklist | A new, empty ordinary account | |
| `14-inbox.png` | Inbox | Ben | |
| `15-settings.png` | Settings | Ben | |
