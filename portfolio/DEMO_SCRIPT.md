# Demo script (3–5 minutes)

A screen-share walkthrough. Timings add up to about 4½ minutes; the steps marked *optional* can be dropped to stay near 3.

## Before you start

1. Build and seed (once):

   ```bash
   npm run build
   ```

   ```bash
   npm run db:seed
   ```

2. Start the app and open <http://localhost:3000> in a fresh browser window (not a private window, so offline mode works).

   ```bash
   npm start
   ```

3. Re-seed shortly before an important demo, so "today" and "overdue" match the day you present.
4. Close other tabs and turn off notifications. Zoom the browser to 110–125% if sharing a small window.

Personas used: **Ben** (software developer) for the main flow, **Daniel** (team lead) for the planner, **Elena** for the isolation check.

## The script

### 1. Landing page — `/welcome` (30 s)

**Do:** Open <http://localhost:3000>; you land on `/welcome`. Scroll past the hero to the feature cards and the **Product tour** tabs.

**Say:** "TaskFlow is a local-first productivity app: tasks, calendar, Kanban, a day planner, focus timer, habits, goals and analytics in one place. It runs on this laptop with a SQLite file, so it costs nothing to run and keeps working offline. Every image on this page is a screenshot of the real app."

### 2. Choose a persona — `/demo` (20 s)

**Do:** Click **Explore the demo**, then **Open as Ben**.

**Say:** "There are five demo accounts with weeks of history. One-click entry only works locally, so the shared demo password is never shown on a public page."

### 3. Capture in plain English — `/` dashboard (40 s)

**Do:** In the quick-capture box type:

```
Renew passport tomorrow at 4pm, high priority #Home
```

Before saving, point at the chips that appear as you type (date, time, priority, project), then press Enter.

**Say:** "The parser picks out the date, time, priority and project. No AI: it is a set of deterministic rules with unit tests, so it is free, private and predictable."

### 4. Board and calendar — `/board`, `/calendar` (50 s)

**Do:** On **Board**, drag a card from *In progress* to *In review*. On **Calendar**, switch to **Week** and drag a task to another day.

**Say:** "Every change is a command. The browser applies it immediately, saves it to a queue on the device, and the server validates it again and applies it in its own transaction. That one path gives instant UI, offline editing and sync between tabs. Drag and drop also works with touch and the keyboard."

### 5. Smart Day Planner — `/planner` as Daniel (50 s)

**Do:** Account menu (initials, top right) → **Switch demo account** → **Open as Daniel** → **Day Planner**. Point at the reasons under each task, the locked meeting and the *Did not fit* list. If it is late in the day, click **Tomorrow**. Click **Apply**, then **Undo** in the toast.

**Say:** "It ranks open work by deadline, priority and estimate, keeps fixed events where they are, fits the rest into working hours and says why each task was picked. It only suggests: nothing changes until you apply it, and applying can be undone."

### 6. Focus and habits — `/focus`, `/habits` *(optional, 30 s)*

**Do:** On **Focus**, choose a task under *Working on* and press **Start**; navigate to **Habits** and show the timer still running in the header. Tick today's circle on a habit.

**Say:** "The timer stores an end time, not a countdown, so it survives navigation and reloads."

### 7. Offline — any page *(optional, 40 s)*

**Do:** Open developer tools → Network → **Offline**. Complete a task and reload the page. Switch back to **Online** and watch the sync indicator in the header turn to a tick.

**Say:** "With the server unreachable the app still loads from the service worker and the offline copy in IndexedDB. The change waits in the queue and syncs when the connection is back."

### 8. Isolation — switch to Elena (30 s)

**Do:** Account menu → **Switch demo account** → **Open as Elena**. Open **Habits** to show her streaks.

**Say:** "A different account sees only its own data. Every server query is scoped to the signed-in user, and switching clears this browser's cached copy. An end-to-end test checks that nothing from one persona appears in another."

### 9. Close (20 s)

**Say:** "It is TypeScript end to end: Next.js and React, SQLite through Drizzle, zod for the shared command schema. It has unit tests and Playwright tests on Chromium, Firefox and WebKit with automated accessibility checks. The trade-offs, like last-write-wins and no cloud sync, are written up in the architecture document."

## If something goes wrong

| Problem | Recovery |
| --- | --- |
| The demo page says the accounts have not been created | Run `npm run db:seed` and reload |
| The demo page says demo mode is not available | You are not on `localhost`; open <http://localhost:3000/demo> |
| The Day Planner says today's hours are over | Click **Tomorrow** |
| Data looks stale or changed by an earlier rehearsal | Run `npm run db:seed` again; only the demo accounts are reset |
