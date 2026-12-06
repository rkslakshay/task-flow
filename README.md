# TaskFlow

**Your work, habits, and goals. Finally in sync.**

TaskFlow is a local-first productivity workspace: tasks, projects, a calendar, a Kanban board, a smart day planner, focus sessions, habits, goals, analytics and a rule-based assistant, in one app that runs on your own computer.

It costs nothing to run. There are no paid services, no AI APIs, no trackers and no accounts with third parties. Your data lives in one SQLite file on your own machine, and the app keeps working offline.

![The TaskFlow dashboard, signed in as a demo account](portfolio/screenshots/03-dashboard.png)

## Why it was built

Planning a day usually means switching between a to-do list, a calendar, a habit tracker and a timer, none of which know about the others. The all-in-one alternatives tend to be subscription cloud services that hold your data. TaskFlow is an attempt to do the joined-up version with three constraints: it must cost nothing to run, keep data on the user's own machine, and never claim more than it does (its "smart" features are explainable rules, not AI). It is a personal portfolio project; the design decisions and trade-offs are written up in [PORTFOLIO_CASE_STUDY.md](PORTFOLIO_CASE_STUDY.md).

## Highlights

- **Tasks that understand plain English:** "Call the bank tomorrow at 10am, high priority" becomes a dated, timed, high-priority task. Subtasks, checklists, labels, estimates, recurrence and reminders.
- **Plan, schedule and do in one place:** month/week/day calendar and a Kanban board with drag and drop (mouse, touch and keyboard), plus a Day Planner that fits your work into your working hours and explains each choice.
- **Focus, habits and goals:** Pomodoro and custom focus sessions linked to tasks, daily and weekly habits with streaks, goals with milestones.
- **Analytics from your own activity:** completion trends, streaks, on-time rate, estimate accuracy, focus time and habit consistency.
- **Local-first and offline:** an installable PWA with an offline copy in the browser; changes queue on the device and sync to a local SQLite database.
- **Accounts done carefully:** scrypt-hashed passwords, hashed session tokens in HttpOnly cookies, per-user data isolation, recovery keys instead of email.
- **Tested across browsers:** unit and integration tests, and Playwright end-to-end tests on Chromium, Firefox and WebKit with automated accessibility checks.

## Quick start

With [Node.js](https://nodejs.org) 20.9 or newer, in the project folder:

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

Then open <http://localhost:3000> and choose **Explore the demo**. The `db:seed` step is optional; it creates five demo accounts (see [Demo accounts](#demo-accounts)).

## Contents

- [Why it was built](#why-it-was-built)
- [Highlights](#highlights)
- [Quick start](#quick-start)
- [Screenshots](#screenshots)
- [Tech stack](#tech-stack)
- [Architecture in brief](#architecture-in-brief)
- [Local setup](#local-setup)
- [Demo accounts](#demo-accounts)
- [Testing](#testing)
- [Backups](#backups)
- [What's in it](#whats-in-it)
- [Known limitations](#known-limitations)
- [Zero-cost by design](#zero-cost-by-design)
- [Commands](#commands)
- [Documentation](#documentation)
- [Licence](#licence)

## Screenshots

All 15 screenshots are of the running app with the included demo data, captured by `npm run screenshots` from a temporary database that is deleted afterwards (see [DEMO_GUIDE.md](DEMO_GUIDE.md#regenerating-the-screenshots)).

| | |
| --- | --- |
| ![Landing page](portfolio/screenshots/01-landing.png) Landing page | ![Demo account picker](portfolio/screenshots/02-demo-selection.png) Demo account picker |
| ![Tasks](portfolio/screenshots/04-tasks.png) Tasks | ![Calendar](portfolio/screenshots/05-calendar.png) Calendar |
| ![Kanban board](portfolio/screenshots/06-kanban.png) Kanban board | ![Smart Day Planner](portfolio/screenshots/07-day-planner.png) Smart Day Planner |
| ![Focus timer](portfolio/screenshots/08-focus.png) Focus timer | ![Habits](portfolio/screenshots/09-habits.png) Habits |
| ![Goals](portfolio/screenshots/10-goals.png) Goals | ![Analytics](portfolio/screenshots/11-analytics.png) Analytics |
| ![First-run checklist](portfolio/screenshots/13-first-run-onboarding.png) First-run checklist | <img src="portfolio/screenshots/12-mobile-dashboard.png" alt="Dashboard on a phone" width="220"> Phone layout |
| ![Inbox](portfolio/screenshots/14-inbox.png) Inbox | ![Settings](portfolio/screenshots/15-settings.png) Settings |

## Tech stack

| Layer | Choice |
| --- | --- |
| App framework | Next.js 16 (App Router), React 19, TypeScript |
| Styling and UI | Tailwind CSS 4, Radix primitives, lucide icons, Geist and Instrument Serif fonts (bundled, no font CDN) |
| Data | SQLite through `@libsql/client` and Drizzle ORM, with migrations applied on start |
| Validation | zod, shared by the browser and the server |
| Client state | zustand, IndexedDB (`idb-keyval`) for the offline copy, a service worker for the app shell |
| Interaction | dnd-kit (mouse, touch and keyboard drag and drop), cmdk command palette, recharts, react-hook-form |
| Testing | Vitest (unit and integration), Playwright on Chromium, Firefox and WebKit, axe-core accessibility checks |

All dependencies are open source and free. There are no runtime calls to any external service.

## Architecture in brief

Every change is a validated **command** (`task.create`, `habit.log`, ...). The browser applies it to its local copy at once, queues it on the device, and sends it to the Next.js server, which checks the session, validates it again and applies it to SQLite in a transaction. The same mechanism gives instant UI, offline editing and multi-tab sync. Planning, prioritisation and the assistant are deterministic functions that run locally.

Details, diagrams and trade-offs: [ARCHITECTURE.md](ARCHITECTURE.md).

## Local setup

You need [Node.js](https://nodejs.org) 20.9 or newer (free). Nothing else: no database server, accounts, API keys or `.env` file.

1. Clone or download this repository and open a terminal in its folder.
2. Install the dependencies (first time, and after updates):

   ```bash
   npm install
   ```

3. Build the app:

   ```bash
   npm run build
   ```

4. Start it:

   ```bash
   npm start
   ```

5. Open <http://localhost:3000>. The landing page links to **Sign in**, where you can create an account, and to the demo accounts described below.

On first start, TaskFlow creates its database at `data/taskflow.db` and sets up its tables. Your data stays in that file and survives restarts.

**Save your recovery key.** It is shown once when you register. TaskFlow sends no email, so the key is the only way to reset a forgotten password.

To stop the app, press `Ctrl` + `C` in the terminal. To start it again later, run `npm start` (no need to rebuild unless the code changed).

**Port 3000 already in use?** Run `npx next start -p 3001` and open <http://localhost:3001>.

## Demo accounts

Five optional demo accounts show TaskFlow with weeks of realistic history already in it. Create them once:

```bash
npm run db:seed
```

Then open <http://localhost:3000/demo> (or click **Explore the demo** on the landing page) and pick a persona:

| Persona | Account | Worth a look |
| --- | --- | --- |
| Aisha Khan, student | `aisha@demo.taskflow.test` | Focus history, dissertation goal, repeating study task |
| Ben Carter, software developer | `ben@demo.taskflow.test` | Release board, twelve weeks of trends, an overdue bug |
| Chloe Martin, freelance designer | `chloe@demo.taskflow.test` | Client deadlines on the calendar, unscheduled work |
| Daniel Okafor, team lead | `daniel@demo.taskflow.test` | A full day for the Day Planner, hiring goal |
| Elena Rossi, fitness and home life | `elena@demo.taskflow.test` | Habit streaks, marathon goal |

- **One click, local only.** The demo page and the list under the sign-in form open an account without a password, but only in *local demo mode*: by default, when the app is opened on the computer it runs on (`localhost`, `127.0.0.1` or `::1`). The shared password is not shown on any page.
- **Choosing deliberately.** Set `TASKFLOW_DEMO_MODE=on` to offer one-click demo sign-in on any address (a public demo server), or `TASKFLOW_DEMO_MODE=off` to turn it off. If you put TaskFlow behind a reverse proxy, set it explicitly, because a proxy may forward requests as `localhost`.
- **Password sign-in** also works: every demo account uses `taskflow-demo`. This is a **demo-only** password, published on purpose; the accounts hold generated sample data. Never put real information in them, and never reuse that password anywhere else.
- **Read-only.** The demo accounts are shared, so they can be explored but not changed: every screen, search, filter and analytics view works, and the server refuses every change with a clear message. Accounts you create yourself are fully editable.
- **Separate data.** Each account sees only its own records. Opening a demo account first signs out and clears what this browser cached, and the account menu has *Switch demo account* to go back to the picker.
- **Refreshing.** Running `npm run db:seed` again recreates all five from scratch, with dates relative to today. It never touches any other account, and nothing about the demo appears on an install where it was never run.

A guided walkthrough for each persona is in [DEMO_GUIDE.md](DEMO_GUIDE.md).

## Testing

```bash
npm run verify
```

This runs type checking, lint, the unit and integration tests and a production build. For the browser tests, build first and then run them:

```bash
npm run build
```

```bash
npm run test:e2e
```

They run against the production build on Chromium (desktop and a Pixel 7 phone profile), Firefox and WebKit, with their own throwaway database (`data/e2e-test.db`), never `data/taskflow.db`. Coverage and the latest results: [TESTING_REPORT.md](TESTING_REPORT.md).

## Backups

Your tasks live in `data/taskflow.db` on this computer. Keep a copy somewhere else, such as a USB drive or another machine. There are two ways to back up.

**1. Whole database (recommended before any update).** While the app runs or not:

```bash
npm run db:backup
```

This writes a consistent copy to `backups/taskflow-<date>.db`. To restore it:

1. Stop the app.
2. Copy the backup file over `data/taskflow.db`.
3. Delete `data/taskflow.db-wal` and `data/taskflow.db-shm` if they exist.
4. Start the app again.

**2. In the app (per account).** Settings → *Download backup* saves a JSON file of your account (no passwords). Settings → *Import or restore* shows what the file contains before you choose to *Merge* it in or *Replace* your data. Replace asks you to confirm, and if anything goes wrong nothing changes.

The `data/` and `backups/` folders, and downloaded `taskflow-backup-*.json` files, are excluded from Git, so your personal data is never committed.

## What's in it

| Module | Highlights |
| --- | --- |
| Dashboard | Greeting, daily progress, priorities, deadlines, weekly chart, habits, recent activity, quick capture, a getting-started checklist |
| Tasks | Priorities, dates, estimates, categories, labels, subtasks, checklists, recurrence, reminders, search, filters, sorting, **saved views**, bulk actions, archive, **undo delete**, drag and drop, keyboard navigation |
| Smart Inbox | Type naturally ("Finish database assignment tomorrow at 6 PM, high priority"), review what was understood, then save |
| Calendar | Month, week and day views, drag to reschedule, **drag an edge to change length**, an unscheduled tray, deadline markers, filters, keyboard navigation |
| Board | To Do, In Progress, In Review, Completed, with drag and drop |
| Projects | Colors, icons, deadlines, progress, list and board views |
| Habits | Daily and weekly habits, streaks, a correctable calendar, consistency |
| Focus | Pomodoro and custom sessions, breaks, task-linked sessions, history. Survives reloads |
| Goals | Target dates, milestones, linked projects, suggested step templates |
| Analytics | Daily, weekly and monthly trends, streaks, priority mix, focus, habits, projects. Only your real data |
| Day Planner | Ranks work, fits it around fixed events, flags overload, **moves all overdue work at once** (with undo). Changes nothing until you approve |
| Assistant | Rule-based planning help from your own data. No AI service involved |
| Notifications | In-app history, due-date, overdue, habit and focus alerts, optional browser notifications |
| Command palette | Ctrl/Cmd+K search and actions, plus keyboard shortcuts (press `?`) |
| Settings | Profile, themes, timezone, week start, defaults, label and category management, backup with a preview before restoring, account security |
| PWA | Installable, opens offline, edits offline, syncs when reconnected |

## Keyboard shortcuts

Press `?` anywhere for the full list. The most useful:

| Keys | Action |
| --- | --- |
| `Ctrl`/`Cmd` + `K` | Search and run any command |
| `C` | New task |
| `G` then a letter | Go to a screen, for example `G` `T` for Tasks |
| `J` / `K`, `Enter`, `X`, `Delete`, `/` | Task list: move, open, complete, delete, search |
| `←` / `→`, `T`, `M` / `W` / `D` | Calendar: move, today, change view |

## Upgrading an existing install

Updates may add database columns. They are applied automatically when the app starts, but take a copy first:

```bash
npm run db:backup
```

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

The November 2026 release polish adds one column (`users.data_version`), used to avoid re-downloading unchanged data.

## Known limitations

- **One computer by default.** There is no cloud sync. Using it from a phone means reaching your computer over the network, or hosting the server yourself.
- **Not encrypted at rest.** `data/taskflow.db` is a plain SQLite file; protect it like any personal file.
- **No email.** Password resets use the recovery key shown at sign-up.
- **Rules, not AI.** The planner and assistant are deterministic; the assistant says so when it does not understand. The task parser is English only.
- **Notifications need the app open** in a tab or as an installed app.
- **Offline edits** use last-write-wins if the same field is changed on two devices.

The full list is in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md#known-limitations).

## Zero-cost by design

TaskFlow needs Node.js and nothing else: no database server, no API keys, no `.env` file, no credit card. Every dependency is free and open source, fonts and icons are bundled, and the app makes no calls to outside services at runtime. [ZERO_COST_ARCHITECTURE.md](ZERO_COST_ARCHITECTURE.md) lists every dependency and the free hosting options with their limits.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server (service worker off), on the local SQLite file `data/taskflow.db` |
| `npm run build`, `npm start` | Production build and server |
| `npm run verify` | Types, lint, unit tests and build |
| `npm test` | Unit and integration tests |
| `npm run test:e2e` | Browser tests on Chromium, Firefox and WebKit against the production build (run `npm run build` first; about 15 minutes) |
| `npm run test:remote` | Opt-in tests against a disposable Turso database named in the Git-ignored `.env.remote-test` (see [DATABASE_SETUP.md](DATABASE_SETUP.md#remote-integration-tests-opt-in)); never part of `npm test` |
| `npm run db:backup` | Consistent copy of the database into `backups/` |
| `npm run db:seed` | Optional five demo accounts, opened from `/demo` |
| `npm run db:migrate` | Applies database migrations (automatic for a local file; add `-- --remote --confirm-host=<host>` for Turso) |
| `npm run screenshots` | Re-captures all 15 images in `portfolio/screenshots/` and the nine landing images in `public/screens/`, from a new temporary database that is deleted afterwards; never uses `data/` or `backups/` (run `npm run build` first) |

## Documentation

- [DEPLOYMENT.md](DEPLOYMENT.md): optional free hosting on Vercel (Mumbai, `bom1`) with a Turso database (prepared, not yet deployed; automatic deploys off)
- [DATABASE_SETUP.md](DATABASE_SETUP.md): local SQLite and Turso, migrations, seeding, deletes, backups
- [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md): what TaskFlow is, who it is for, and its scope
- [ARCHITECTURE.md](ARCHITECTURE.md): how the pieces fit, the sync model, security, trade-offs
- [DEMO_GUIDE.md](DEMO_GUIDE.md): the five personas, a guided tour and a short demo script
- [PORTFOLIO_CASE_STUDY.md](PORTFOLIO_CASE_STUDY.md): problem, decisions, challenges and lessons
- [SETUP_GUIDE.md](SETUP_GUIDE.md): install, phone access, backups, troubleshooting
- [ZERO_COST_ARCHITECTURE.md](ZERO_COST_ARCHITECTURE.md): design, every dependency, hosting options and their limits
- [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md): tables, relationships, security
- [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md): feature-by-feature status and known limitations
- [TESTING_REPORT.md](TESTING_REPORT.md): what is tested and the latest results
- [PRODUCT_AUDIT.md](PRODUCT_AUDIT.md): product-quality audit, what was fixed, what to build next and what not to
- [PROJECT_ROADMAP.md](PROJECT_ROADMAP.md): phases and possible next steps

## Licence

TaskFlow is released under the [MIT Licence](LICENSE). Copyright (c) 2026 Lakshay Sharma.
