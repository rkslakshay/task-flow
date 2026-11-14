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
- To reset everything you changed: run `npm run db:seed` again. Only the five demo accounts are recreated; no other account is touched.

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
- **Day Planner:** an overdue bug. Try **Move to today**, then undo it from the toast.

### Chloe Martin, freelance designer

Running a bakery rebrand, her portfolio refresh and the business admin.

- **Calendar:** client deadlines across the month. Switch to Week view and drag a task to another day.
- **Unscheduled tray:** tasks with no date, ready to drag onto the calendar.
- **Projects:** progress and deadlines for each client.

### Daniel Okafor, team lead

Planning next quarter, hiring two engineers and running 1:1s.

- **Day Planner:** a crowded day with a fixed meeting, high-priority work and something that does not fit, each with the reason it was picked.
- **Goals:** "Grow the team to 8 engineers", two milestones in.
- **Assistant:** ask "Am I overloaded?" or "Plan my day".

### Elena Rossi, fitness and home life

Training for a marathon, renovating a kitchen and learning Spanish.

- **Habits:** four habits, daily and weekly, with current and longest streaks. Click a past day in the calendar to correct it.
- **Goals:** "Run a marathon under 4 hours", ending with race day.
- **Analytics:** habit consistency next to task trends.

## A five-minute demo script

A route through the app for an interview or a screen share. Each step names what to say.

1. **Landing page (30 s).** Open <http://localhost:3000>. "TaskFlow is a local-first productivity app. Everything you see here is a real screenshot; it runs on this laptop with a SQLite file, no cloud and no paid services."
2. **Pick a persona (15 s).** **Explore the demo** → **Open as Ben**. "Five demo accounts with weeks of history. One click locally, and the shared password is never shown on a page."
3. **Capture in plain words (45 s).** On the dashboard, type `Renew passport tomorrow at 4pm, high priority #Home` in quick capture. "The parser fills in date, time, priority and project. No AI: these are deterministic rules with unit tests."
4. **Board and calendar (45 s).** Board: drag a card from In progress to In review. Calendar: drag a task to another day. "Every change is a command, applied instantly in the browser, queued on the device and confirmed by the server in a transaction."
5. **Day Planner (45 s).** "It ranks work by deadline, priority and estimate, fits it into working hours, and explains each choice. It only suggests; nothing changes until I apply it." Click **Apply**, then undo from the toast.
6. **Focus and habits (30 s).** Start a focus session linked to a task; move to another page and point out the timer still running in the header. Tick a habit.
7. **Offline (45 s).** Open the browser's developer tools, set the network to Offline, complete a task and reload. "It still opens and still edits. The change is queued and syncs when the server is back." Go back online and watch the sync indicator turn to a tick.
8. **Isolation (30 s).** Account menu → **Switch demo account** → **Open as Elena**. "Different account, different data. Switching clears the browser's cached copy, and an end-to-end test checks that nothing leaks between personas."
9. **Close (15 s).** "Tests run on Chromium, Firefox and WebKit, including accessibility checks with axe. The trade-offs, such as last-write-wins and no cloud sync, are written up in the architecture document."

## Regenerating the screenshots

`portfolio/screenshots/` and the landing page images in `public/screens/` come from the running app:

```bash
npm run build
```

```bash
npm run screenshots
```

The script seeds a separate throwaway database (`data/portfolio.db`), starts its own server on port 3200, signs in as the personas, captures 1440×900 screenshots (the phone view at 390×844, 2×), and stops the server. It never opens `data/taskflow.db`. Pass part of a file name to capture only some, for example `npm run screenshots -- calendar`.

| File | Shows | Account |
| --- | --- | --- |
| `01-landing.png` | Landing page hero | Signed out |
| `02-demo-selection.png` | Demo account picker | Signed out |
| `03-dashboard.png` | Dashboard | Ben |
| `04-tasks.png` | Task list | Ben |
| `05-calendar.png` | Calendar, month view | Chloe |
| `06-kanban.png` | Kanban board | Ben |
| `07-day-planner.png` | Smart Day Planner | Daniel |
| `08-focus.png` | Focus timer and history | Aisha |
| `09-habits.png` | Habits and streaks | Elena |
| `10-goals.png` | Goals and milestones | Elena |
| `11-analytics.png` | Analytics | Ben |
| `12-mobile-dashboard.png` | Dashboard on a phone | Elena |
| `13-first-run-onboarding.png` | First-run checklist | A new, empty account |
