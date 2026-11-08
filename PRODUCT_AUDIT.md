# Product audit

**Reviewed 7–8 November 2026.** Scope: every page and module, every menu and dialog, data persistence, modules working together, offline sync, authentication, data isolation, phone and touch use, performance and accessibility.

## Verdict

The core held up: data isolation, authentication and persistence survived every attack and check, and clicking every control on every screen raised no errors. The serious problems were elsewhere:

- Touch drag had never worked on phones.
- Offline edits and typed text could be silently lost in specific situations.
- Large accounts became very slow.

All of these are now fixed. What remains is polish, plus checks that need a real phone.

## How it was reviewed

Suspected problems were first written as automated tests and run against the unchanged app, so each finding below is evidence-based unless marked otherwise. Fixes then had to make those tests pass, and the tests stay in the suite as regression protection.

| Method | Covers |
| --- | --- |
| Probes run before any fix | Editing safety, module interplay, keyboard, security, offline |
| Crawler | Clicks every control on all 15 screens, watching for errors and frozen pages |
| Action tests | Each menu item and secondary action, checked for its actual effect |
| axe-core accessibility scan | All 14 main routes in dark and light, plus dialogs |
| Real touch events | Long-press drag, swipe scrolling, target sizes, field sizes |
| 5,000-task stress test | Load times and interaction speed on an extreme account |
| Firefox and WebKit | The core end-to-end suite |
| Visual review | Screenshots of screens and dialogs, desktop and phone, in both themes |

**Marked (review)** means found by reading the code. The fix has a test, but the bug was not first reproduced on the unmodified app.

---

## 1. Critical bugs (all fixed)

| # | Problem | Impact | Fix |
| --- | --- | --- | --- |
| C1 | **Touch drag never worked** on the board, calendar or list. A pointer sensor claimed each touch and then cancelled it | The core mobile interaction was dead. Earlier tests missed it by using mouse events | Mouse and touch sensors instead; verified with injected touch events |
| C2 | **One invalid change discarded up to 50 good ones** in the offline queue | Silent loss of offline work | The queue retries one at a time and drops only the bad command. Changes are now validated before being accepted |
| C3 | **Text typed in the task dialog was lost when closing with Escape** | Silent loss of notes and titles | Unsaved text commits as the dialog closes |
| C4 | **Severe slowdown on large accounts**: completing a task took 6 s, the board took 13 s to open, and the list had 67,750 page elements | Effectively unusable at 5,000 tasks | Fixed a quadratic lookup per row, capped rendering with "Show more", cached date formatting, and grouped storage writes |
| C5 | **Offline mostly broke after signing out and back in**: only 1 page was cached | Most screens would not open offline | The app tops up its cached screens on every signed-in start |

## 2. Important issues (all fixed)

### Data correctness

| Problem | Fix |
| --- | --- |
| Dragging a card down one place on the board did nothing | Corrected the position calculation |
| A task added straight to Completed had no completion time, so analytics ignored it | Sets the completion time |
| Changing the focus length in Settings did not affect an idle timer | An untouched timer follows Settings |
| Completing an overdue recurring task created a next occurrence that was already overdue (review) | Rolls forward to today or later |
| Completing some overdue tasks after a digest set off fresh overdue alerts (review) | A digest now covers everything overdue when it was sent |
| Work scheduled at a time, with no deadline, never got a reminder (review) | Reminders use the start time when there is one |
| No way to turn off a task's reminder (review) | Added "No reminder" |
| Over-long titles appeared to save and were then rejected | Explained inline, and saving is blocked |
| Clearing a task's title left it blank on screen | Restores the saved title |
| Cancelling a delete from a task's menu opened the task instead | Stopped the click passing through to the row |
| The command palette could not find tasks past the 500th | Searches all tasks |

### Security

Data isolation had **no failures**: reads, writes, references and id-hijacking across accounts were all refused.

| Problem | Fix |
| --- | --- |
| **Pressing Enter before a sign-in page had loaded put the password in the address bar**, and so in browser history and server logs | Forms use POST, and submit stays disabled until the page is ready |
| Backup import stored settings without validating them | Settings pass normal validation or are ignored |
| The sign-in redirect relied on string checks, which browsers' URL parsing can defeat (review) | Now parses the URL properly and requires the same site |
| Requests with an opaque origin caused a server error rather than a clean refusal | Returns 403 |
| Two simultaneous sign-ups with one email could cause a server error (review) | Returns a clear conflict message |
| Active users were still signed out 30 days after login, because the browser's cookie never extended (review) | Extends with use; verified by test |

### Offline

| Problem | Fix |
| --- | --- |
| Individual project pages could not open offline | One cached shell now serves every project address |

### Accessibility

Scans went from serious violations on **every screen** to none, in both themes.

| Problem | Fix |
| --- | --- |
| Tasks could not be opened by keyboard on the list, board or calendar | Titles are real buttons; Enter opens, Space picks up to drag |
| Text failed contrast standards in both themes, including white on the light-mode accent | Adjusted colour tokens to meet WCAG AA |
| The label button was announced as just "Labels" to screen readers | Fields holding controls are now groups |
| Nested interactive elements, and account button name mismatch | Corrected |
| No way to skip the navigation | Added a skip link |

### Phone

| Problem | Fix |
| --- | --- |
| Check circles had an 18 px touch target | 34 px target, with the same look |
| Small buttons were hard to hit | Larger on phones |
| Fields under 16 px make iPhones zoom the page on focus | 16 px on phones |
| Toasts covered the bottom navigation | Sit above it |
| Dragging on the board and calendar overshot its target, because edge scrolling was too fast | Gentler scrolling |
| The list had no drag handle on phones | Handle shown, with touch support |

## 3. UI and UX improvements

**Fixed**

- **Selected states and focus borders were invisible across the whole app.** A stray CSS rule overrode every border colour. This single fix improved many screens.
- Dialogs opened with a focus ring on the close button. They now focus the dialog itself.
- Task dialog actions were below the fold. They now sit in a sticky bar, one row on phones, with a note that changes save automatically.
- Long task titles now grow the field rather than being cut off.
- Goal progress said "21 of 27 steps" on a card showing 4 milestones. It now reads "1 of 4 milestones, 20 of 23 project tasks".
- Calendar: deadlines are marked on their own day when the work is scheduled earlier.
- Settings now uses the same page header as every other screen.
- Removed dead space around the phone assistant, and at the bottom of all phone screens.
- Activity feed wording ("Focused On" became "Focused on").
- Screens left open past midnight now move on to the new day.
- The "System" theme now follows the operating system as it changes.

**Remaining, in priority order** (updated after the release polish below)

| Item | Status |
| --- | --- |
| Task dialog is long | **Done** in the release polish: common fields first, the rest under "More options" |
| No inline category creation; labels and categories cannot be renamed | **Done** in the release polish |
| The priority "Default" option in quick capture actually sets None | **Done**: it now uses the default from Settings |
| The sort control shows "Priority" with no "Sort:" prefix | Still open. Minor |
| View switchers use tab semantics without tab panels | Still open. Passes automated checks, but is not strictly correct for screen readers |

## 4. Important improvements not yet made

Not fixed because they are larger changes or need something outside this environment.

| Priority | Item | Note |
| --- | --- | --- |
| High | **Try it on a real iPhone and Android phone** | Touch events were injected into Chromium's phone mode; iOS install and notifications are unverified |
| ~~High~~ | ~~Undo for delete~~ | **Done** in the release polish |
| ~~Medium~~ | ~~Incremental sync~~ | **Done** in the release polish, as version checks: see below |
| Medium | **Screen-reader pass** | axe's own documentation says it finds about 57% of WCAG issues automatically; no human or screen reader has used it |
| Low | Content-Security-Policy, and per-IP sign-in limits | Matter if publicly hosted, little on a personal install |
| Low | Database encryption at rest | Disk encryption covers this today |

## 5. Advanced features worth adding

All can be built at ₹0 with no new service. In rough order of value for effort:

1. **Saved views**, such as "Work, high priority, this week". A hallmark of premium apps, and filtering already exists. **Done.**
2. **Reschedule all overdue** in one action. High daily value and very little work. **Done.**
3. **Keyboard list navigation** (`j`/`k`, `x` to complete, `e` to edit). Linear's signature feel. **Done** (Enter or O opens).
4. **Drag to resize** calendar blocks, to set duration. **Done.**
5. **Task templates**, reusable with their subtasks and checklists.
6. **Weekly review**: a guided look at finished, slipped and upcoming work, using data already there.
7. **Markdown in descriptions**, using a free library.
8. **Calendar preview of future recurring tasks**.
9. **Task dependencies** ("blocked by"), used by the planner when ordering work.
10. **`.ics` calendar export**, so other calendars can show TaskFlow's dates, with no API or account.
11. **CSV import**, to ease moving from other apps.

## 6. Features that should not be added

| Feature | Why not |
| --- | --- |
| **Real-time collaboration and team workspaces** | Needs a live server, permissions and conflict resolution. It would turn a calm personal tool into a different product |
| **Cloud AI chat** | Costs money and sends private data away, breaking the ₹0 rule. The rule-based assistant already covers the useful cases |
| **Bundled local AI model** | Large downloads and hardware demands for little gain over rules |
| **Native iOS and Android apps** | Paid developer accounts and two more codebases. The PWA covers this |
| **Two-way Google or Outlook calendar sync** | OAuth app review and a permanently hosted server. Export covers most of the need |
| **Email or SMS reminders** | Needs a sending service, which brings cost and deliverability problems |
| **Push notifications while the app is closed** | Needs an always-on server. The current limitation is honest and documented |
| **Gantt charts and resource planning** | Team project-management features. Overkill for personal planning |
| **Custom Kanban columns and workflow builders** | Complicates status across planner, analytics and calendar for rare benefit |
| **Plugin system** | A large permanent maintenance and security burden |
| **Points, badges and leaderboards** | Streaks already motivate. More tends to feel like clutter |
| **File attachments** | Storage and backup size grow quickly. Links in descriptions cover most cases |

## 7. Release polish (8 November 2026)

### How the remaining work was prioritised

Each candidate was weighed on value to a daily user, risk to working features, and the code it adds to maintain.

| Improvement | Value | Risk | Decision |
| --- | --- | --- | --- |
| Undo for deleted tasks | High: deletes were the only irreversible everyday action | Low: reuses the existing create command | Built |
| Move all overdue tasks at once | High: a daily chore | Low | Built |
| Saved views | High for heavy users | Low: stored in settings, no schema change | Built |
| Shorter task dialog | High, especially on phones | Medium: many tests depend on it | Built, tests updated |
| Rename labels and categories, create categories inline | Medium | Low: commands already existed | Built |
| Backup preview and safer restore | Medium: protects against the most destructive action | Low | Built |
| Keyboard shortcuts for list and calendar | Medium for keyboard users | Low | Built |
| Resize calendar blocks | Medium | Medium: competes with drag | Built, with keyboard support |
| First-run checklist | Medium for new users | Low | Built |
| Sync efficiency | Medium locally, high on any hosted setup | **Highest**: touches data integrity | Built conservatively, with fallbacks |
| Weekly review, templates, dependencies, `.ics` export | Medium | Medium to high | Left for later; see section 5 |

### What was built

| Feature | Details |
| --- | --- |
| **Undo delete** | Every delete offers Undo for 8 seconds. It restores the task exactly (same id, dates, labels, checklist) with its subtasks. Focus sessions that were linked to it stay unlinked. Keyboard deletes get the same undo |
| **Saved views** | Save any combination of search, filters and sort as a named view. Views appear as chips above the task list and in the command palette, and sync to all devices |
| **Move all overdue** | A banner in the Day Planner and two command-palette actions move every overdue task to today or tomorrow. Times of day and start-to-due gaps are kept, and Undo puts everything back |
| **Labels and categories** | Rename and recolour in Settings without losing assignments. Each shows how many tasks use it, and deleting one in use asks first. Categories can be created from inside a task |
| **Task dialog** | Status, priority, project, due date and labels first. Category, start date, estimate, actual time, reminder and repeat sit under **More options**, which opens by itself when any of them is set and shows a summary when collapsed. The due date takes the full width on phones |
| **Backup and restore** | Choosing a file shows what is in it (counts, date, whether it came from another account) before anything is sent. Invalid files are rejected on the spot. Replace requires a confirmation tick. Settings shows when this device last downloaded a backup and nudges after 14 days |
| **Calendar** | Drag a block's bottom edge to set its length in 15-minute steps, or focus the edge and use the arrow keys. Keys: ← and → move, T is today, M, W and D switch views. Edge scrolling during drags is gentler |
| **Keyboard** | Task list: J and K move, Enter or O opens, X completes, Delete deletes (with undo), / searches. The shortcuts list (`?`) covers all of them |
| **Getting started** | A dashboard checklist (capture, dates, project, habit, focus, backup) ticks itself from real data and can be dismissed for good |
| **Quick capture** | "Default" priority now really uses the default from Settings |

### Sync efficiency, and why it stays reliable

Before, every confirmed change was followed by a full download of the account (2.7 MB at 5,000 tasks). Now:

- The server keeps a **data version** per account, which rises by one for every applied change.
- After sending its own changes, a device compares versions. If the new version is exactly the old one plus its own accepted changes, nothing else happened, so its local copy already matches and nothing is downloaded. **Any** mismatch, rejection or unknown state falls back to the full download, as before.
- Background checks (every minute while visible, on focus, and when another tab saves) ask "anything new since version N?". The answer is a few bytes when nothing changed.
- Opening the app still does one full download, so any drift corrects itself.
- Applying the same change twice is now harmless in every case, and checklist items keep their ids on the server, so the local copy matches exactly.

**Database change:** this adds one column (`users.data_version`). The migration runs automatically the next time the app starts. Run `npm run db:backup` before upgrading, as with any update.

### Visual polish

Every screen was reviewed in dark, light and phone views, with these results:

- The new elements follow the existing card, chip and button styles.
- Two problems were found and fixed: the due date was cramped on phones, and a focus ring appeared around dialogs opened from the file picker.
- The Day Planner's overdue banner now wraps cleanly on phones.
- No console errors appeared on any screen.

### Found and fixed during validation

Running every suite on three engines turned up four real issues, all fixed and now covered by tests:

| Problem | Fix |
| --- | --- |
| **Calendar drops could land a slot or an hour late.** The drop target was the slot the dragged chip overlapped most, not the one under the pointer. It showed up in WebKit about half the time, and could happen anywhere | The drop now goes under the pointer. Passed 8 of 8 on WebKit afterwards |
| A second board drag started within a quarter-second of the previous drop was silently ignored, because of the drop animation | Drop animation removed, as the calendar already had |
| The getting-started card made the phone dashboard scroll sideways | Grid items can now shrink |
| Opening a saved view from the palette on another screen showed the unfiltered list | The view is handed over in app state rather than read from an address bar that had not updated yet |

## Budget

**₹0 maintained.** No dependency was added in the release polish. The only addition overall is `@axe-core/playwright`, a free, open-source test-only tool that does not ship in the app. Firefox and WebKit are free downloads used only for testing. No feature was removed.
