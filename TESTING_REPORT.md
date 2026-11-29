# Testing report

**Latest full run: 29 November 2026**, final release check after the Vintage Earth redesign. Windows 11, Node 24.19, against the production build. Earlier findings and changes are in [PRODUCT_AUDIT.md](PRODUCT_AUDIT.md).

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npm run typecheck` | Pass, no errors |
| Lint | `npm run lint` | Pass, 0 errors, 1 warning |
| Unit and integration | `npm test` | **152 of 152 passed** |
| End-to-end, Chromium desktop | `npm run test:e2e` | **81 of 81 passed** (after one test fix, below) |
| End-to-end, Chromium phone (Pixel 7) | mobile suites | **13 of 13 passed** |
| End-to-end, Firefox | core and release-polish suites | **34 of 34 passed** (after the same fix) |
| End-to-end, WebKit (Safari's engine) | core and release-polish suites | **34 of 34 passed** (after the same fix and one rerun) |
| Production build | `npm run build` | Pass |
| Production dependency audit | `npm audit --omit=dev` | 0 vulnerabilities |

The one lint warning is informational: React Compiler skips optimising the habit form because React Hook Form's `watch()` cannot be memoized. It behaves correctly.

`npm audit` including development tools reports 12 moderate advisories, all in the ESLint TypeScript chain, which never ships. No dependency was added in the release polish.

**Your data:** all testing used throwaway databases (`data/e2e-test.db`, plus review and debug copies that were deleted afterwards). `data/taskflow.db` was never opened; its timestamp is unchanged from 7 November.

### 29 November run

Final check of the release branch, including the Vintage Earth redesign. Clean on the first run: TypeScript, lint (0 errors, 1 warning), 152 of 152 unit tests, the production build, the production dependency audit (0 vulnerabilities), and **162 of 162 browser tests** (Chromium desktop 81, Chromium phone 13, Firefox 34, WebKit 34) with no retries or flaky results. The build used a separate output folder (`NEXT_DIST_DIR=.next-qa`) so an app already running from `.next` was not disturbed.

### 24 November run

TypeScript, lint (0 errors, 1 warning), 152 of 152 unit tests, the production build and the production dependency audit (0 vulnerabilities) passed. The browser suite had 159 passes and 3 failures, all the same test:

- **The getting-started test failed on all three engines.** It clicked the planner's "Tomorrow" switch as a button, but the switch is a tab. On 14 November it passed only because the run happened in the New York evening, when the planner shows a separate "Plan tomorrow" button that matched by accident. The test now selects the tab; it then passed 9 of 9 (three repeats on each engine). Test bug, not an app bug.
- **No other intermittent failures** in this run. The WebKit board-drag test, which failed once on 14 November and passed on rerun, passed first time.

The demo test now also checks that the demo password is absent from the HTML and every script of `/welcome`, `/demo` and `/login`.

### 14 November run

The full run had 158 passes and 4 failures:

- **The notifications test failed on all three engines.** It created a task due "yesterday" computed in UTC, while the test browser runs in New York time. Between midnight and 5 am UTC that date is still today in New York, so the task was not overdue and no alert appeared. This is a test bug that depended on the hour, not an app bug; the test now uses a date two days back. It then passed 6 of 6 (two repeats on each engine).
- **The board drag test failed once on WebKit** and passed 2 of 2 on the rerun. Playwright's WebKit build for Windows is noticeably slower, and this test has been intermittent there before.

New in this run: `landing.spec.ts`, `mobile-landing.spec.ts`, a rewritten `demo.spec.ts`, an extended getting-started test and `tests/unit/demo-mode.test.ts`.

**Your data:** `data/taskflow.db` was not opened by any test or by the screenshot script; its timestamp is unchanged since the demo accounts were created on 14 November at 02:56. Screenshots use their own throwaway `data/portfolio.db`.

### How the 8 November run got there

The first full run after the release polish had 6 failures, and the second had 2. Each was diagnosed before anything was changed:

- **Real problems, fixed in the app:** calendar drops landing a slot late (WebKit about half the time), a quick second board drag being ignored, the phone dashboard scrolling sideways, and saved views opened from the palette not applying.
- **Test problems, fixed in the tests:** pressing keys before a screen had loaded, a drop target placed at the edge of a scrolling grid, a selector for a field that had moved under "More options", and a navigation racing the app's own redirect.

After the calendar fix, the drag test passed 8 of 8 repeats on WebKit, against 4 of 8 before. Chromium was 8 of 8 throughout.

## Performance: an account with 5,000 tasks

From `tests/e2e/perf.spec.ts`, times in milliseconds. Before is the app as first built; after is the final build.

| Measure | Before | After |
| --- | --- | --- |
| Complete a task | 6,023 | 220 |
| Open the board | 12,927 | 347 |
| Open the task list | 6,552 | 934 |
| Open a task's dialog | 2,431 | 228 |
| Search keystroke | 697 | 206 |
| Open the calendar | 2,895 | 359 |
| Open analytics | 1,710 | 479 |
| Page elements on the task list | 67,750 | 2,986 |
| Command palette finds the 5,000th task | Could not | 182 |

Timings vary by a few hundred milliseconds between runs on this machine.

**Sync:** before the release polish, every change was followed by a full download (2.7 MB at this size). Now your own changes download nothing, which the sync test checks. A background "anything new?" check is under 200 bytes when nothing changed. Opening the app, or picking up another device's change, still downloads the full 2.7 MB in about 0.2 s.

### Release-polish features: `tests/e2e/polish.spec.ts`

Runs on all three engines:

| Feature | What is checked |
| --- | --- |
| Undo delete | Task, subtask, label and checklist come back exactly, on the server too |
| Saved views | Save, switch, survive a reload, open from the palette on another screen, delete |
| Move all overdue | Times of day and start-to-due gaps kept, and undo restores every original date |
| Labels | Rename and recolour keep assignments; deleting one in use asks first |
| Task dialog | "More options" collapsed for plain tasks, open when used, summary when collapsed; inline category creation |
| Calendar | Dragging a block's edge and arrow keys change its length; keyboard view switching |
| Task list keyboard | J/K, Enter, X, Delete with undo, / |
| Getting started | Ticks itself from real data (task, planning the day); dismissal survives a reload; Settings brings it back |
| Sync | No large download after your own change; a second device picks up a change; a no-change check is tiny |
| Quick capture | "Default" priority uses the setting |

Elsewhere: the backup test now checks the preview, on-the-spot rejection of bad files and the Replace confirmation. The phone tests check the due-date width and the overdue banner. Unit tests cover version counting, checklist ids and idempotent creates.

## What the tests cover

### Unit and integration: `tests/unit`

- **Parser (44 tests):** the example from the brief, date, time, priority, duration, recurrence and tag forms, ordinary words that must not be misread, impossible dates, malformed input, determinism.
- **Domain logic:** date arithmetic, timezones and daylight saving, recurrence (including finishing late), habit streaks, planner ranking and fitting, analytics, filtering and sorting, notification rules (including digests and start-time reminders), the assistant, command validation and reducers.
- **Sign-in redirect safety:** ten malicious `next` values, including tab and backslash tricks.
- **Server, against a real SQLite file:** password hashing, session token storage, throttling, foreign keys and cascades, persistence round trips, idempotent replay, secrets absent from snapshots, backup and restore.
- **User isolation:** every cross-user read, write, reference and id-hijack attempt is refused.

### End-to-end: `tests/e2e`

| File | Covers |
| --- | --- |
| `app.spec.ts` | Core journeys: auth, the full task lifecycle, board, calendar, projects, habits, goals, focus, analytics, planner, assistant, notifications, palette, settings, backup, isolation, several tabs, install and offline. **Runs on all three engines** |
| `actions.spec.ts` | Each menu item and secondary action, checked for its effect: every task-dialog field, subtasks, project, habit and goal menus, planner apply, undo and move, calendar filters and markers, labels and categories, account changes, shell controls, undo |
| `audit.spec.ts` | Editing safety, module interplay, keyboard access, security probes, offline after re-sign-in, cleanup on sign-out, installability, axe scans in both themes, and the crawler that clicks every control |
| `mobile.spec.ts`, `mobile-touch.spec.ts` | Phone layout on every screen, real touch events for drag and swipe, target and font sizes, toast placement, dialog fit |
| `perf.spec.ts` | The 5,000-task stress test above |
| `landing.spec.ts` | Signed-out `/` goes to the landing page; in-page links, every screenshot loads, links to demo and sign-in and back; keyboard-operable product tour tabs; axe on `/welcome` and `/demo`; signed-in visitors get "Open TaskFlow" |
| `mobile-landing.spec.ts` | `/welcome`, `/demo` and `/login` fit a phone without sideways scrolling; main actions work by tap |
| `demo.spec.ts` | Demo hidden until seeded; the demo endpoint refuses other accounts; all five personas open with one click and see exactly their own projects; no record id is shared between any two personas; the password is not on any page; switching personas leaves nothing of the previous one in the UI, the API or the device cache, and the previous account keeps its changes |
| `polish.spec.ts` | The release-polish features listed above. **Runs on all three engines** |

## Bugs found during the audit

All are fixed, and each is now covered by a test. "Before" means the test was run first against the unmodified app and failed; "review" means the bug was found by reading the code.

| Bug | Found by |
| --- | --- |
| Touch drag never worked on phones | Before (injected touch events) |
| One invalid change discarded the whole offline batch | Before |
| Text typed in the task dialog was lost on Escape | Before |
| Severe slowdown on large accounts | Before (stress test) |
| Most screens would not open offline after signing out and back in | Before |
| Password put in the address bar when submitting before the page loaded | Before |
| Every border colour utility overridden, so selected states were invisible | Visual review |
| Cancelling a delete opened the task | Before |
| Dragging down one place on the board did nothing | Before |
| Tasks added to Completed had no completion time | Before |
| Focus length change ignored by an idle timer | Before |
| Clearing a title left it blank | Before |
| Palette could not find tasks past the 500th | Before (stress test) |
| Malformed settings accepted from a backup | Before |
| Opaque origin caused a server error | Before |
| Serious accessibility violations on every route in both themes: contrast, accessible names, nested controls | Before (axe) |
| Label button announced only as "Labels" | Action test |
| Tasks not openable by keyboard; no skip link | Before |
| Small touch targets, iOS zoom, toast over navigation, dialog overflow | Before |
| Drag targets overshot by fast edge scrolling on board and calendar | Touch test, WebKit run |
| A WebKit offline failure turned out to be a leak in a test that left browser sessions open. The test now closes them. Separately, offline caching now fetches one screen at a time after the page loads, as a precaution for slow phones | WebKit run |
| Late recurring occurrences, digest re-alerts, start-time reminders, cookie not extending, sign-up race | Review |

## Not covered by automated testing

- **Real phones.** Touch was tested by injecting touch events into Chromium's phone mode. iPhone Safari, Android Chrome, actual install prompts and notifications on a device were not exercised.
- **Real Safari.** WebKit here is Playwright's Windows build: the same engine, but not Apple's browser. The Firefox and WebKit runs cover the core and release-polish suites (`app.spec.ts`, `polish.spec.ts`), not the audit, action and phone suites.
- **System notifications.** The rules and in-app delivery are tested; the operating-system popup needs a real permission grant.
- **Sound** on session completion.
- **Remote hosting.** Vercel with Turso was not run, because it needs accounts in your name.
- **Screen readers.** The axe scans pass, but no person has used TaskFlow with a screen reader.

See [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) for the status of each feature.

## Reproducing

```bash
npm run verify
```

```bash
npx playwright install chromium firefox webkit
```

```bash
npm run test:e2e
```

`npm run test:e2e` runs everything on all projects, about 15 minutes in total on this machine. To run only Chromium:

```bash
npx playwright test --project=desktop --project=mobile
```
