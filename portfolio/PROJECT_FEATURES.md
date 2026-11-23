# Implemented features

Everything listed here is in the current code. Items marked *(tested)* are exercised by automated tests; others were checked by hand. Ideas that are not built are listed separately at the end and are **not** features.

## Core functionality

### Tasks
- Create, edit, complete, reopen, duplicate, archive, restore and delete tasks *(tested)*
- Undo for delete (including subtasks, labels and checklist), archive and complete *(tested)*
- Priorities (none to urgent), due dates with or without a time, start times, estimates and actual time *(tested)*
- Subtasks and checklists *(tested)*
- Labels and categories, with rename, recolour and safe delete *(tested)*
- Recurring tasks (daily, weekly on chosen days, monthly, yearly, every N units); the next occurrence is created on completion *(tested)*
- Reminders *(tested)*
- Search, filters, sorting, saved views and bulk actions *(tested)*
- Natural-language quick capture: dates, times, priority, duration, recurrence, `#project`, `@label` (English only) *(tested)*
- Inbox for unsorted capture *(tested)*

### Planning and scheduling
- Calendar with month, week and day views; drag to reschedule; drag an edge or use arrow keys to change length; unscheduled tray; deadline markers; filters *(tested)*
- Kanban board with To do, In progress, In review and Done; drag and drop by mouse, touch and keyboard *(tested)*
- Projects with colour, icon, description, deadline, progress, and list and board views *(tested)*
- Smart Day Planner for today or tomorrow: ranked suggestions with reasons, fixed events kept, capacity and working hours respected, "did not fit" list, seven-day load forecast, apply with undo *(tested)*
- Move all overdue work to today or tomorrow in one step, with undo *(tested)*

### Focus, habits and goals
- Focus timer: Pomodoro cycle with short and long breaks, custom lengths, linked to a task, history and daily chart *(tested)*
- Focus timer keeps running across pages and reloads (it stores an end time)
- Habits: daily or weekly targets, streaks, month calendar for correcting past days, consistency *(tested)*
- Goals: target dates, milestones, linked projects, progress *(tested)*

### Insight
- Dashboard: greeting, daily progress, stats, ranked priorities, deadlines, weekly chart, habits, recent activity, quick capture *(tested in part)*
- Analytics: daily, weekly and monthly completion, streaks, on-time rate, estimate accuracy, priority mix, focus time, habit consistency, project progress *(tested)*
- Rule-based assistant: "What should I do next?", "Plan my day", "Summarize my week", "Am I overloaded?", priority suggestions, goal breakdown, task creation *(tested)*

## Supporting functionality

### Accounts and security
- Register, sign in, sign out, persistent sessions with sliding expiry *(tested)*
- Password reset with a recovery key; change password, change email, new recovery key, delete account *(tested)*
- scrypt password hashing, hashed session tokens, HttpOnly SameSite cookies, same-origin checks, login throttling *(tested)*
- Per-user data isolation on the server and in the browser cache *(tested)*

### Local-first and offline
- Installable PWA; opens and edits offline after one online sign-in *(tested)*
- On-device change queue and IndexedDB snapshot; sync on reconnect, focus, visibility and across tabs *(tested)*
- Backup and restore of an account as JSON, with a preview and merge or replace *(tested)*
- Whole-database backup command (`npm run db:backup`)

### Interface
- Command palette (Ctrl/Cmd+K) and keyboard shortcuts throughout *(tested)*
- In-app notifications for due, overdue, habit and focus events *(tested)*
- Optional browser notifications (checked by hand; not covered by automated tests)
- Light and dark themes, five accent colours, time zone, week start and default settings *(tested)*
- Responsive phone layout with touch drag *(tested)*
- Accessibility: keyboard operation, visible focus, reduced motion, automated axe-core checks in both themes *(tested)*

### Presentation
- Public landing page with real screenshots and a keyboard-operable product tour *(tested)*
- Demo picker with five seeded personas and local-only one-click demo mode *(tested)*
- Optional first-run checklist that ticks itself off from real data *(tested)*
- Screenshot capture script against an isolated database

## Not implemented (ideas only)

- Sync between devices or any cloud service
- Sharing, collaboration or teams
- Email of any kind
- Encryption of the database file
- Calendar import or export (iCal)
- Push notifications while the app is closed
- Non-English task parsing
