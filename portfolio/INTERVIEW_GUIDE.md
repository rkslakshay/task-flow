# Interview guide

How to talk about TaskFlow in a technical interview. Code references are relative to the repository root so you can open them while answering.

## The 30-second pitch

"TaskFlow is a local-first productivity app I designed and built on my own: tasks, a calendar, a Kanban board, a day planner, a focus timer, habits, goals and analytics in one place. It runs on the user's own machine with Next.js and SQLite, costs nothing to run, and works offline as an installable web app. The interesting part is the sync model: every change is a validated command that's applied instantly in the browser, queued on the device and replayed on the server in a transaction, so one mechanism gives instant UI, offline editing and multi-tab sync. It's tested end to end on Chromium, Firefox and WebKit."

## The two-minute version

1. **Problem.** People juggle separate apps for tasks, calendar, habits and focus. The integrated alternatives are subscription cloud services. I wanted the integrated version with three constraints: free to run, data on your own machine, and no feature that claims more than it does.
2. **Architecture.** One Next.js app (App Router) serves pages and an API. Data is in SQLite through Drizzle ORM. The browser keeps a full copy in memory and IndexedDB.
3. **Sync.** All writes are commands with a shared zod schema. Optimistic in the browser, queued in `localStorage`, executed on the server one transaction each, with idempotent creates and a per-user version number to decide when a full refresh is needed.
4. **Smart features without AI.** A natural-language parser and a Day Planner, both deterministic and unit tested, and the planner explains its choices.
5. **Quality.** Vitest for domain logic and server code; Playwright against the production build on four browser profiles; axe-core accessibility scans.

## Architecture explanation

```
Browser: React UI → applyCommand (pure reducer) → zustand store
            ├─ pending queue → localStorage
            └─ snapshot      → IndexedDB
         Service worker caches the app shell
                │ POST /api/commands, GET /api/data?since=N
Server:  proxy.ts (cookie gate) → route handlers (origin check, session,
         zod validation, one transaction per command, data version)
                │
         SQLite file (libSQL client + Drizzle, migrations on start)
```

Key files:

- `src/lib/commands.ts` — the command schema (28 command types, such as `task.update`, `habit.log`, `focus.create`).
- `src/lib/client/store.ts` — optimistic apply, queue, snapshot, sync and refresh logic.
- `src/lib/server/commands.ts` — `executeCommand`, ownership checks, `bumpVersion`, `getSnapshot`.
- `src/app/api/commands/route.ts` — runs commands in order, each in its own transaction, and reports per command.
- `src/proxy.ts` — redirects requests without a session cookie to the landing or sign-in page.

**Why commands instead of REST resources?** Because offline editing needs a log of intent anyway. Once changes are commands, the same object drives the optimistic update, the persistent queue, the retry, the server write and multi-tab broadcast. Adding a feature means adding a command type and its reducer case, not another sync path.

## Database design

- **Tables:** users (with a JSON settings column and a `data_version`), sessions, login attempts, projects, categories, labels, tasks, task-labels (join), checklist items, habits, habit logs, focus sessions, goals, milestones, goal-projects (join), notifications, activity. Full detail: `DATABASE_SCHEMA.md` and `src/db/schema.ts`.
- **Ownership:** every user-owned table has `user_id` referencing `users` with `ON DELETE CASCADE`, and an index on it. Deleting an account removes everything.
- **Relationships:** tasks reference projects and categories with `ON DELETE SET NULL`, so deleting a project keeps its tasks. Subtasks are tasks with a `parent_id`. Labels and goal-project links are many-to-many join tables.
- **Client-generated ids:** UUIDs are created in the browser so a task can be used (and referenced by subtasks) before the server has seen it. Inserts use `ON CONFLICT DO NOTHING`, which makes a retried create harmless.
- **Migrations:** Drizzle Kit generates SQL into `drizzle/`; the app applies pending migrations when it starts, so upgrades need no manual step.
- **Why SQLite:** zero setup and zero cost, a single file that's easy to back up (`VACUUM INTO` for a consistent copy while running), and plenty fast for one person's data. The libSQL client means the same code could point at a remote libSQL database if someone chose to host it.

## Local-first, explained

- The browser is the first place a change happens; the server is the source of truth.
- On start, the client shows the IndexedDB snapshot immediately, then fetches fresh data.
- After a batch is confirmed, if the server's new version equals the old version plus the number of confirmed commands, nothing else changed and no download is needed. Otherwise the client fetches a full snapshot.
- Other tabs are notified through `BroadcastChannel`; other devices notice on focus, visibility change or a 60-second poll, via `GET /api/data?since=N`, which returns `{ unchanged: true }` when nothing changed.
- Conflicts are last-write-wins per field. I chose that deliberately for a single-person app and documented it. A multi-user version would need field-level merges or CRDTs.

## Authentication and account isolation

- **Passwords and recovery keys:** scrypt with a random salt (N = 2^15), parameters stored with the hash so they can be raised later, compared in constant time.
- **Sessions:** 32 random bytes as the token; only its SHA-256 hash is stored. Cookie is `HttpOnly`, `SameSite=Lax`, `Secure` over HTTPS, and expiry slides with use.
- **CSRF defence:** `SameSite` cookies plus an explicit same-origin check on every state-changing route (an opaque `Origin: null` is rejected).
- **Brute force:** failed sign-ins and recovery attempts are throttled per account.
- **Server isolation:** every query filters by the signed-in user's id. When a command references other records (a project, label or parent task), the server checks that they belong to the same user (`assertOwned`), so ids from another account are rejected.
- **Client isolation:** the browser cache is per device, not per session, so sign-out and signing in as a different account clear the IndexedDB snapshot, the queue and timers. An end-to-end test signs in as one demo persona, creates data, switches persona and asserts nothing from the first appears in the UI, the API response or the device cache.
- **Demo mode:** one-click demo sign-in goes through an endpoint that only accepts the five demo addresses and is enabled only for loopback hosts unless `TASKFLOW_DEMO_MODE` says otherwise. It never applies to real accounts.

## Offline functionality

- The service worker precaches the app shell and static assets and, after the first load, warms the main pages one by one.
- With the snapshot in IndexedDB every screen renders offline; edits go into the queue and are sent when the server is reachable.
- Limits I would mention: an account must sign in online once per device; account actions need the server; storage can be evicted by the browser under disk pressure.

## Engineering challenges and solutions

| Challenge | What happened | Solution |
| --- | --- | --- |
| Time zones | A `TZDate`'s ISO string kept its offset, and "yesterday" in UTC was "today" in New York, breaking overdue logic and a test | Day keys (`YYYY-MM-DD`) for all-day dates, explicit time-zone conversion for timed ones, tests that run in a fixed non-UTC zone |
| Durable offline queue | IndexedDB writes are asynchronous; closing the tab right after an edit could lose it | Write the queue synchronously to `localStorage`; keep the larger snapshot in IndexedDB, debounced |
| Batch failures | One invalid command in a batch could discard the rest | Run each command in its own transaction and report results individually; keep unconfirmed commands |
| Touch drag | The pointer sensor blocked scrolling on phones | Separate mouse, long-press touch and keyboard sensors in dnd-kit |
| Calendar drops in WebKit | Drops landed one slot late about half the time | Collision detection based on the pointer position instead of rectangle overlap; verified 8 of 8 repeats |
| CSS layering | An unlayered global `border-color` rule overrode Tailwind utilities | Move base rules into `@layer base` |
| Build touching data | `next build` prerendered the sign-in page and opened the local database | Mark database-reading pages as dynamic; check that the build leaves the database file untouched |
| Overdue rescheduling | Moving overdue tasks to today kept times that had already passed, so they were immediately overdue again | Keep future times; turn passed ones into all-day tasks; undo restores everything |

## Likely questions and suggested answers

**Why not a cloud backend like Firebase or Supabase?**
"The constraint was zero cost and data on the user's machine. A hosted backend brings accounts, billing limits and a third party holding the data. SQLite with a small Next.js server meets the need, and the libSQL client keeps a path open to a hosted database if someone wants one."

**How do you prevent one user from reading another's data?**
"Every query is scoped by user id, and any id a command references is checked for ownership before it is used. On the client, the cache is cleared on sign-out or account switch. Both are covered by tests, including a test that tries to attach another user's project."

**What happens if two devices edit the same task offline?**
"Each field is last-write-wins by the order the server receives the commands. For one person that is predictable; I would not ship it for collaboration without a merge strategy such as per-field timestamps or CRDTs."

**How is the Day Planner 'smart' without AI?**
"It scores each open task by deadline proximity, priority, overdue state and estimate, keeps fixed events, and greedily fills the remaining working hours up to a capacity. Each suggestion carries its reasons, and nothing changes until the user applies it. It is deterministic and unit tested."

**How do you test something offline-first?**
"Unit tests cover the pure reducer and server command execution against a temporary SQLite file. Playwright runs against the production build with its own database and exercises offline mode, multiple tabs, a second device, sign-out cleanup and session expiry with a pending queue."

**What would you do differently or next?**
"I would design sync with explicit per-field versions from the start, so multi-device merges are possible. Next steps would be optional encrypted sync, showing future recurrences on the calendar, and testing with screen readers and real phones."

**What was the hardest bug?**
Pick one from the table above you can tell in detail. The WebKit calendar drop is a good story: intermittent, browser-specific, reproduced with repeated runs, fixed by changing collision detection, and verified by repeating the test.

**How big is it?**
Answer from the repository if asked (`src/` has about 70 source files); do not estimate users or traffic, because it has none.

## Things not to claim

- No production users, uptime or performance figures beyond the documented 5,000-task stress test in `TESTING_REPORT.md`.
- No AI or machine learning.
- No encryption at rest and no cloud sync.
- Accessibility was checked automatically and with the keyboard, not with screen readers or on physical phones.
