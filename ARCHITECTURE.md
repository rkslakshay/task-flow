# Architecture

TaskFlow is a single Next.js application that you run on your own computer. One process serves the pages and the API, and stores everything in one SQLite file. The browser keeps its own copy of your data so the interface is instant and works offline.

```
┌──────────────────────── Browser ─────────────────────────┐
│ React UI (App Router pages, client components)           │
│   │ dispatch(command)                                     │
│   ▼                                                       │
│ applyCommand reducer ──► in-memory store (zustand)        │
│   │                         │                             │
│   ▼                         ▼                             │
│ pending queue          snapshot in IndexedDB              │
│ (localStorage)         (offline copy, per account)        │
│   │                                                       │
│ Service worker: caches the app shell for offline start    │
└───┼──────────────────────────────────────────────────────┘
    │ POST /api/commands  (batch of commands)
    │ GET  /api/data?since=<version>
    ▼
┌──────────── Next.js server (same computer) ──────────────┐
│ proxy.ts: no session cookie → landing or sign-in page    │
│ Route handlers: same-origin check, session lookup,       │
│ zod validation, one transaction per command,             │
│ per-user data version                                    │
└───┼──────────────────────────────────────────────────────┘
    ▼
 data/taskflow.db  (SQLite via libsql + Drizzle ORM,
                    migrations applied on start)
```

## Source layout

| Path | What lives there |
| --- | --- |
| `src/app/welcome`, `src/app/demo` | Public landing page and demo account picker (server components) |
| `src/app/(auth)` | Sign in, register, password reset with a recovery key |
| `src/app/(app)` | The signed-in app: dashboard, inbox, tasks, calendar, board, projects, planner, habits, focus, goals, analytics, assistant, notifications, settings |
| `src/app/api` | `auth/[action]`, `commands`, `data`, `backup` route handlers |
| `src/lib/commands.ts` | The zod schema of every command: the one contract between browser and server |
| `src/lib/client` | The client store and sync engine, actions, focus timer, notifications |
| `src/lib/server` | Command execution, authentication, demo mode |
| `src/lib/*.ts` | Pure domain logic: parser, planner, recurrence, analytics, habits, assistant, dates |
| `src/db` | Drizzle schema, connection and migrations |
| `scripts` | Migrate, backup, seed demo accounts, capture screenshots |
| `tests/unit`, `tests/e2e` | Vitest and Playwright suites |

## The command model

Every change, from completing a task to logging a habit, is a **command**: a small object such as `{ type: "task.update", id, patch, at }`, validated by one shared zod schema.

1. **The browser applies it first.** `applyCommand` is a pure reducer over the in-memory data. The UI updates immediately; there is no loading state for edits.
2. **It is queued on the device.** Pending commands are written to `localStorage`, and the whole data snapshot to IndexedDB, so a reload or a lost connection loses nothing.
3. **The server applies it again.** `POST /api/commands` checks the session and the request origin, validates each command, and executes each one in its own SQLite transaction scoped to the signed-in user. Creates are idempotent, so a retried batch never duplicates records.
4. **Versions keep everyone in step.** Each user has a `data_version` that increases with every change. When the server's new version equals the old one plus the commands just confirmed, the browser knows nothing else changed and keeps its copy. Otherwise it downloads a fresh snapshot.
5. **Other tabs and devices catch up cheaply.** The client asks `GET /api/data?since=<version>` on focus, when the tab becomes visible, every 60 seconds, and when another tab broadcasts a change. An unchanged account answers `{ unchanged: true }` without sending data.

Conflicts are resolved last-write-wins per field. That is a deliberate simplification for a single-person app; see the trade-offs below.

## Offline

- The service worker caches the application shell and static assets, and warms the main pages after the first load, so the app can start with no connection.
- With the snapshot in IndexedDB, every screen renders offline, and edits queue up and sync when the server is reachable.
- An account must have signed in online once on a device before it can open offline. Account actions (password change, backups) need the server.

## Authentication and isolation

- Passwords and recovery keys are hashed with scrypt. Session tokens are random, stored only as SHA-256 hashes, and sent as an `HttpOnly`, `SameSite=Lax` cookie with a sliding 30-day expiry.
- Every API route checks the session and that the request comes from the same origin. Sign-in and recovery are throttled per account after repeated failures.
- Every query is scoped to the signed-in user's id. There is no shared data between accounts.
- On sign-out, and whenever a different account signs in on the same browser, the local cache, queue and timers are cleared, so one account's data never appears in another's.

### Local demo mode

The five demo accounts are ordinary accounts created by `npm run db:seed`. One-click entry goes through `POST /api/auth/demo`, which accepts only those five addresses and runs only when demo mode is enabled (`src/lib/server/demo-mode.ts`):

| `TASKFLOW_DEMO_MODE` | Behaviour |
| --- | --- |
| unset | Enabled only when the request's host is `localhost`, `*.localhost`, `127.x.x.x` or `::1` |
| `on` | Always enabled, for a deliberate public demo |
| `off` | Disabled; demo accounts still work with their password |

This avoids printing the shared password on a page. The host check is a convenience, not a security boundary: it can only ever reach the demo accounts, whose password is documented anyway. Behind a reverse proxy that forwards requests as `localhost`, set the variable explicitly.

## Deterministic intelligence

Nothing in TaskFlow calls an AI service. The "smart" parts are plain functions with unit tests:

- **Natural-language capture** (`parser.ts`): dates, times, priorities, durations, recurrence, `#project` and `@label` from English text.
- **Day Planner** (`planner.ts`): scores open tasks by deadline, priority, overdue state and estimate, places them around fixed events within your working hours and daily capacity, and explains each pick. It only suggests; nothing changes until you apply it.
- **Assistant** (`assistant.ts`): recognises a fixed set of requests ("plan my day", "am I overloaded?", "summarize my week") and answers from your own data.
- **Analytics** (`analytics.ts`): trends, streaks, on-time rate and estimate accuracy, computed in the browser.

## Data

SQLite holds users (with their settings), sessions, login attempts, projects, categories, labels, tasks (with subtasks, checklist items and recurrence), habits and habit logs, focus sessions, goals with milestones and linked projects, notifications and an activity log. Table-by-table detail is in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). Migrations live in `drizzle/` and run automatically when the server starts.

## Trade-offs

| Decision | Why | Cost |
| --- | --- | --- |
| SQLite file, self-hosted | Zero cost, zero setup, trivially backed up | No multi-device sync unless you host the server somewhere reachable |
| Command log over REST resources | One mechanism for instant UI, offline, retries and multi-tab sync | Every feature must express its changes as commands |
| Last-write-wins per field | Simple and predictable for one person | Concurrent edits to the same field on two devices: the later one wins silently |
| Rules instead of AI | Free, private, explainable, testable | Understands only the phrasings it was written for |
| Recovery keys instead of email | No email service, no cost, no third party | A lost key and a lost password mean a lost account |
| Full snapshot on change from elsewhere | Simple and correct | Larger downloads for very large accounts |
