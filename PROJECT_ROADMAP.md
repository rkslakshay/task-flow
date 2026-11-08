# Project roadmap

## Delivered

| Phase | Scope | State |
| --- | --- | --- |
| 1 | Project setup, architecture, design system | Done |
| 2 | Application shell, navigation, dashboard | Done |
| 3 | Complete task management | Done |
| 4 | Database and authentication | Done |
| 5 | Projects, labels, subtasks, task operations | Done |
| 6 | Calendar and Kanban | Done |
| 7 | Habits, goals, focus timer | Done |
| 8 | Analytics and Smart Day Planner | Done |
| 9 | Local productivity assistant | Done |
| 10 | Notifications and command palette | Done |
| 11 | PWA and offline functionality | Done |
| 12 | Testing, bug fixing, security, optimization | Done |
| 13 | Zero-cost deployment preparation | Prepared; hosted deployment not run, as it needs your accounts |

The database and auth were built first, ahead of the suggested order, since every other module depends on them.

## Possible next steps

None of these are needed for the current scope, and all can stay at zero cost.

**Worth doing soon**

- Run on real phones to check touch drag and iPhone behaviour, which automated tests could not cover.
- Measure performance with a large dataset and send incremental changes if needed, in place of whole snapshots.
- A scheduled automatic local backup.

**If it grows**

- Calendar preview of future recurring occurrences.
- Importing from CSV or other task apps.
- A full-screen focus view.
- Parser support for other languages.
- Content-Security-Policy with nonces.
- An optional, entirely local AI model for the assistant. Must remain optional, per the brief.
