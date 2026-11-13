# TaskFlow

A local-first productivity platform: tasks, projects, calendar, Kanban, habits, focus sessions, goals, analytics, a day planner and a rule-based assistant, in one app.

It costs nothing to run. There are no paid services, no AI APIs and no accounts with third parties. Your data lives in a SQLite file on your own machine.

## Local setup

You need [Node.js](https://nodejs.org) 20.9 or newer (free). Nothing else: no database server, accounts, API keys or `.env` file.

1. Open a terminal in the TaskFlow folder.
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

5. Open <http://localhost:3000> and create an account.

On first start, TaskFlow creates its database at `data/taskflow.db` and sets up its tables. Your data stays in that file and survives restarts.

**Save your recovery key.** It is shown once when you register. TaskFlow sends no email, so the key is the only way to reset a forgotten password.

To stop the app, press `Ctrl` + `C` in the terminal. To start it again later, run `npm start` (no need to rebuild unless the code changed).

**Port 3000 already in use?** Run `npx next start -p 3001` and open <http://localhost:3001>.

**Optional demo accounts:** `npm run db:seed` creates five labelled accounts with realistic sample data, all with the password `taskflow-demo`:

| Account | Persona |
| --- | --- |
| `aisha@demo.taskflow.test` | Student |
| `ben@demo.taskflow.test` | Software developer |
| `chloe@demo.taskflow.test` | Freelance designer |
| `daniel@demo.taskflow.test` | Team lead |
| `elena@demo.taskflow.test` | Fitness and home life |

Once they exist, the sign-in page lists them at the bottom for one-click sign-in. Running the command again recreates them from scratch. It never touches any other account, and the list does not appear on an install where they were never created.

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

## How it works

Every change is a validated **command**. The browser applies it instantly, saves it to a queue on the device, and sends it to the server when it can. That single mechanism gives instant UI and offline editing across every module. See [ZERO_COST_ARCHITECTURE.md](ZERO_COST_ARCHITECTURE.md).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server (service worker off) |
| `npm run build`, `npm start` | Production build and server |
| `npm run verify` | Types, lint, unit tests and build |
| `npm test` | Unit and integration tests |
| `npm run test:e2e` | Browser tests on Chromium, Firefox and WebKit against the production build (run `npm run build` first; about 15 minutes) |
| `npm run db:backup` | Consistent copy of the database into `backups/` |
| `npm run db:seed` | Optional five demo accounts, shown on the sign-in page |

## Documentation

- [SETUP_GUIDE.md](SETUP_GUIDE.md): install, phone access, backups, troubleshooting
- [ZERO_COST_ARCHITECTURE.md](ZERO_COST_ARCHITECTURE.md): design, every dependency, hosting options and their limits
- [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md): tables, relationships, security
- [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md): feature-by-feature status and known limitations
- [TESTING_REPORT.md](TESTING_REPORT.md): what is tested and the latest results
- [PRODUCT_AUDIT.md](PRODUCT_AUDIT.md): product-quality audit, what was fixed, what to build next and what not to
- [PROJECT_ROADMAP.md](PROJECT_ROADMAP.md): phases and possible next steps
