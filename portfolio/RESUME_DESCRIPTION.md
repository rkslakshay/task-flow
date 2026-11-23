# Resume description

Wording you can copy into a resume or portfolio. Everything below describes what is in this repository; nothing is planned work. It is a personal project with no production users, so there are no usage or performance figures to quote.

## Short entry (2–3 lines)

**TaskFlow — local-first productivity app** · Next.js, React, TypeScript, SQLite, Drizzle ORM, Playwright

Built a full-stack productivity workspace (tasks, calendar, Kanban, day planner, focus timer, habits, goals, analytics) that runs on the user's own machine at zero cost, works offline as an installable PWA, and syncs through a validated command model; tested end to end on Chromium, Firefox and WebKit.

## One-line version

Local-first, offline-capable productivity app in Next.js and SQLite with command-based sync, per-user isolation and cross-browser end-to-end tests.

## Detailed entry (technical resume)

**TaskFlow** — personal project · [repository link]

*Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, SQLite (libSQL) with Drizzle ORM, zod, zustand, IndexedDB, Service Worker, dnd-kit, Vitest, Playwright, axe-core*

- Designed and built a local-first productivity web app combining tasks, projects, a month/week/day calendar, a Kanban board, a focus (Pomodoro) timer, habits with streaks, goals with milestones and analytics, all sharing one data model.
- Implemented a command-based sync engine: every change is a zod-validated command applied optimistically in the browser, persisted in an on-device queue, and executed on the server in its own SQLite transaction with idempotent creates and a per-user data version, giving instant UI, offline editing and multi-tab sync through one write path.
- Made the app work offline as an installable PWA, using IndexedDB for a per-account data snapshot and a service worker that caches the app shell and warms the main pages.
- Built authentication without third-party services: scrypt password hashing, random session tokens stored only as SHA-256 hashes in HttpOnly SameSite cookies, same-origin checks on every write, per-account login throttling, and recovery keys in place of email resets.
- Enforced account isolation on the server (every query scoped to the user; referenced projects, labels and parent tasks checked for ownership) and on the client (local cache cleared on sign-out and account switch), verified by end-to-end tests.
- Wrote deterministic "smart" features instead of AI calls: an English natural-language task parser (dates, times, priority, recurrence, projects, labels) and a Day Planner that ranks work by deadline, priority and estimate, fits it into working hours and explains each suggestion.
- Built accessible drag and drop for mouse, touch and keyboard across the board and calendar, with automated axe-core checks in light and dark themes.
- Created a public landing page, a local-only demo mode with five seeded personas, and a script that captures portfolio screenshots from the real app against an isolated database.
- Tested with Vitest (parser, planner, recurrence, analytics, command execution, auth) and Playwright against the production build on Chromium desktop and mobile profiles, Firefox and WebKit, using a throwaway database.

## Skills demonstrated

Full-stack TypeScript · React Server and Client Components · relational schema design and migrations · offline-first and optimistic UI · sync and idempotency · web security fundamentals (hashing, sessions, CSRF defence, isolation) · accessibility · cross-browser end-to-end testing · technical writing

## Notes on accuracy

- Say "personal project" or "portfolio project"; it has not been deployed for other users.
- The assistant and planner are rule-based. Do not describe them as AI or machine learning.
- Accessibility was checked with automated tools and the keyboard only, not with screen readers.
