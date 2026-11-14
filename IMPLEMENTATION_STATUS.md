# Implementation status

**Tested** means an automated test exercises it. **Implemented** means it is built and was used during development, but no automated test covers that specific path. Updated after the product audit of November 2026; see [PRODUCT_AUDIT.md](PRODUCT_AUDIT.md) for findings and fixes.

## Features

| Module | Feature | Status |
| --- | --- | --- |
| Auth | Register, login, logout, session persistence, protected routes | Tested |
| Auth | Password reset by recovery key, change password, change email, new recovery key, delete account | Tested |
| Auth | Sessions extend with use; password reset signs out other devices | Tested |
| Public | Landing page at `/welcome` (signed-out `/` redirects there), real screenshots, product tour tabs | Tested |
| Public | Demo picker at `/demo`; one-click persona sign-in in local demo mode (`TASKFLOW_DEMO_MODE`); "Switch demo account" | Tested |
| Onboarding | Optional checklist: create a task, create a project, plan your day, start a focus session, track a habit, back up; reopen from Settings or the palette | Tested (task, plan, dismiss, reopen); others Implemented |
| Dashboard | Greeting, date, progress, stats, priorities, deadlines, chart, activity, habits, quick capture | Tested (activity, habits, capture); others Implemented |
| Dashboard | Getting-started checklist that ticks itself and can be dismissed | Tested |
| Tasks | Create, edit, delete, duplicate, priorities, dates, estimates, subtasks, checklists | Tested |
| Tasks | Search, filter, sort, bulk actions, archive and restore, recurrence | Tested |
| Tasks | Categories and labels: create, assign, delete, filter | Tested |
| Tasks | Categories and labels: rename, recolour, usage counts, create a category from inside a task | Tested |
| Tasks | Undo delete, restoring subtasks, labels and checklist | Tested |
| Tasks | Saved views: save, apply, delete, open from the palette, sync to other devices | Tested |
| Tasks | Keyboard: J/K move, Enter/O open, X complete, Delete with undo, / search | Tested |
| Tasks | Task dialog with "More options" for less-used fields | Tested |
| Tasks | Drag-and-drop manual ordering | Implemented; position logic unit tested |
| Tasks | Reminders, including "No reminder" and scheduled start times | Tested (rules); browser delivery Implemented |
| Tasks | "Show more" paging for long lists | Tested for speed; the button itself Implemented |
| Smart Inbox | Natural-language parsing, review before saving, length limit | Tested |
| Calendar | Month, week, day views, navigation, drag rescheduling, unscheduled tray | Tested |
| Calendar | Project and priority filters, overflow link, deadline markers | Tested |
| Calendar | Overlap layout | Implemented |
| Calendar | Drag a block edge or use arrow keys to set its length | Tested |
| Calendar | Keyboard: arrows, T, M/W/D | Tested |
| Board | Four columns, drag between and within columns, filter, add, persistence | Tested |
| Projects | Create, edit, archive, restore, delete, deadlines, icons, progress, task views | Tested |
| Habits | Create, edit, daily and weekly, tracking, streaks, correctable calendar, archive, restore, delete | Tested |
| Focus | Start, pause, resume, custom, breaks, task link, history, survives navigation, follows Settings | Tested |
| Focus | Multiple tabs staying in step | Implemented |
| Goals | Create, edit, milestones, suggested steps, linked projects, achieve, reactivate, drop, delete | Tested |
| Analytics | All metrics computed from real data; empty state with no data | Tested |
| Planner | Ranking, fixed events, capacity, overload, after-hours, approval required, undo, move to next day | Tested |
| Planner | Move all overdue tasks to today or tomorrow, keeping times, with undo (also in the palette) | Tested |
| Assistant | Intents, priority suggestions, goal breakdown, approval-gated actions | Tested |
| Notifications | In-app list, rules, dedupe, preferences, read, dismiss | Tested |
| Notifications | System notifications through the browser | Implemented; see limits below |
| Search | Ctrl/Cmd+K across all tasks, projects, actions, navigation, shortcuts | Tested |
| Settings | Theme, accent, name, timezone, week start, working hours, notification switches, numeric preferences | Tested |
| Data | Backup, restore (replace), rejection of bad files and malformed settings | Tested |
| Data | Backup preview before importing, Replace confirmation, last-backup reminder | Tested |
| Sync | Version checks: no re-download after your own changes; tiny "anything new?" checks pick up other devices | Tested |
| Data | Merge import, import into another account | Tested at server level |
| Data | `db:backup` script | Ran manually |
| PWA | Manifest, icons, service worker, offline shell, installability check | Tested |
| PWA | Offline reading, editing, queueing, sync on reconnect, every screen including project pages | Tested |
| Security | Data isolation, cross-site protection, sign-in redirect safety, anonymous access refused | Tested |
| Accessibility | No serious automated violations on any route in either theme; keyboard access to tasks; skip link | Tested |
| Mobile | Responsive layouts on all screens, navigation, capture, target sizes, field sizes | Tested at phone size |
| Mobile | Touch drag on board and calendar, swipe scrolling | Tested with injected touch events in Chromium; **not yet on a real device** |
| Mobile | Touch reordering in the task list | Implemented |
| Browsers | Core suite on Chromium, Firefox and WebKit | Tested; see [TESTING_REPORT.md](TESTING_REPORT.md) |

**Blocked:** nothing in the local configuration.

**Not verified, requires your accounts:** deploying to Vercel with a Turso database.

## Known limitations

### Browser and device

- **Notifications need the app open.** Rules run in the page, so while TaskFlow is fully closed nothing fires. Reliable background delivery needs a push service, which needs a server always online. They catch up when you next open the app, so you see an alert late rather than never.
- **Background timers.** Browsers throttle hidden tabs, so an end-of-session sound or alert can arrive up to about a minute late. The timer's time itself stays exact because it stores an end time, and a session that finished while the page was closed is recorded on next open.
- **Sound** can be blocked until you have interacted with the page.
- **iPhone:** web notifications require the app to be installed to the home screen, on iOS 16.4 or later. Not tested on a real device.
- **Install and offline need HTTPS or localhost.** Opening TaskFlow on a phone at your computer's network address works as a normal web page, without install or offline.
- **Storage:** browsers can evict site data under severe disk pressure. Edits still queued on the device could be lost in that rare case. Synced data is safe in the database.

### Offline

- An account must have signed in online once on a device before it can open offline.
- Backups, password changes and other account actions need the server.
- Offline edits use last-write-wins. If you edit the same field on two devices, the later sync wins, with no merge prompt.

### Product

- **No email** of any kind, by design. Password recovery uses the recovery key.
- **The assistant is rules, not conversation.** It says so when it does not understand.
- **The parser is English only**, and it guesses bare times: "at 6" means 6 PM and "at 9" means 9 AM. Review the result before saving.
- **Task list reordering** needs the Manual sort.
- **No sharing or collaboration.** Accounts are fully separate.
- **Recurring tasks** generate the next occurrence on completion, so future occurrences do not appear on the calendar ahead of time. Finishing late skips missed occurrences rather than creating overdue ones.
- **Month calendar cells** show three tasks and a "+N" link to that day's view.
- **Long lists:** lists show 100 rows and board columns 50, each with a button for more. A 5,000-task account was measured and stays responsive. Your own changes no longer trigger a download; opening the app, and changes made on another device, still fetch the full data (2.7 MB at that size).
- **Undo delete** restores a task exactly, but focus sessions that were linked to it stay unlinked.
- **Saved views** are stored per account and sync, but are not available inside project pages.

### Security

- The database file is not encrypted at rest. Use disk encryption if that matters.
- There is no Content-Security-Policy header. The first-paint theme script is inline, and Next.js needs inline scripts without nonce support on these pages.
- Sign-in throttling is per account, so someone who knows your email could lock that account's sign-in for 15 minutes. Minor on a personal install, worth revisiting for public hosting.
