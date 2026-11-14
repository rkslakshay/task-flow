# Project overview

## What TaskFlow is

TaskFlow is a personal productivity workspace that joins up the tools people usually keep in separate apps: a task list, a calendar, a Kanban board, a day planner, a focus timer, a habit tracker, goals and analytics. All of them work on the same tasks, so planning, doing and reviewing stay in one place.

It is **local-first**: the server and its SQLite database run on your own computer, the browser keeps an offline copy, and nothing is sent to any third party. It costs nothing to run.

## Who it is for

The five demo personas show the range it was designed around:

| Persona | What they use most |
| --- | --- |
| Student | Deadlines, focus sessions, a long-term goal with milestones |
| Software developer | Kanban board, estimates, analytics, keyboard-first use |
| Freelance designer | Calendar of client deadlines, project progress |
| Team lead | Day Planner on a crowded day, the assistant's workload check |
| Fitness and home life | Habits and streaks, personal goals |

## Scope

### Included

- Tasks with priorities, dates and times, estimates, labels, categories, subtasks, checklists, recurrence, reminders, saved views, bulk actions, archive and undo
- Natural-language capture ("Call the bank tomorrow at 10am, high priority")
- Calendar (month, week, day) and a Kanban board, both with drag and drop by mouse, touch or keyboard
- Projects with colours, icons, deadlines and progress
- Smart Day Planner with explanations, a seven-day load forecast and one-step handling of overdue work
- Focus timer (Pomodoro and custom), linked to tasks, with history
- Habits (daily or weekly) with streaks and a correctable calendar
- Goals with milestones and linked projects
- Analytics computed from your own activity
- A rule-based assistant, notifications, command palette, keyboard shortcuts, light and dark themes
- Installable PWA that works offline
- Accounts with hashed passwords and recovery keys, backup and restore
- A public landing page, a demo account picker and an optional first-run checklist

### Deliberately excluded

- Cloud sync, sharing and collaboration
- Email of any kind
- AI services or any paid API
- Analytics trackers or third-party scripts

## Status

Feature-complete for a single person on one computer, with automated tests across Chromium, Firefox and WebKit. Feature-by-feature status and known limitations: [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md). Test coverage and results: [TESTING_REPORT.md](TESTING_REPORT.md).

## Where to go next

- Run it: [README.md](README.md#local-setup)
- Try the demo: [DEMO_GUIDE.md](DEMO_GUIDE.md)
- How it is built: [ARCHITECTURE.md](ARCHITECTURE.md)
- The story behind it: [PORTFOLIO_CASE_STUDY.md](PORTFOLIO_CASE_STUDY.md)
