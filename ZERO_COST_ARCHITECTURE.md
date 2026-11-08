# Zero-cost architecture

**Budget: ₹0 / $0.** In its intended local configuration, TaskFlow makes no network request to any third party at runtime. It needs no account, API key, card or subscription.

## Design

```
Browser                                              Server (Next.js)
┌─────────────────────────────────────┐              ┌────────────────────────────┐
│ UI reads: view = snapshot + queue   │              │ /api/commands              │
│                                     │  commands    │  zod validation            │
│ dispatch(command)                   │ ───────────► │  ownership checks          │
│  1. apply instantly (pure reducer)  │              │  one transaction each      │
│  2. queue: localStorage (sync)      │              │        │                   │
│  3. snapshot + queue: IndexedDB     │  snapshot    │        ▼                   │
│  4. send when the server is reachable ◄─────────── │ SQLite file (libSQL driver)│
│                                     │  /api/data   │ data/taskflow.db           │
│ Service worker: offline app shell   │              └────────────────────────────┘
└─────────────────────────────────────┘
```

### Why commands

Every change, in every module, is one validated command such as `task.update` or `habit.log`, defined once in `src/lib/commands.ts`.

- **`applyCommand`** (browser) is a pure function that updates the view immediately.
- **`executeCommand`** (server) validates ownership and writes to the database.
- Creates are idempotent, so a queue replayed after a lost response cannot duplicate anything.
- Each command succeeds or fails alone, so one bad edit cannot block an offline queue.

The result is instant UI and offline editing everywhere with one mechanism, rather than per-feature code. Backup import reuses the same commands, so imported data passes exactly the same validation as normal edits.

**Avoiding needless downloads:** each account has a data version that rises with every applied change. After sending its own changes, a device expects the version to have moved by exactly that many; if so, its copy already matches and nothing is downloaded. Any other outcome falls back to a full download. Background checks ask "anything new since version N?", which costs a few bytes when nothing changed. Opening the app always does one full download.

**Conflicts:** last write wins, per field, in the order commands reach the server. This suits one person on a few devices. It is not a real-time collaboration system.

### Why everything is computed in the browser

Analytics, the planner, notification rules, the assistant and the parser are pure TypeScript functions in `src/lib`, working on the local snapshot. So they work offline, have no server cost, are unit-testable, and need no AI service.

### Timezones

Timestamps are stored as UTC. All-day dates are stored as `YYYY-MM-DDT00:00:00.000Z` and read as plain dates, so they never shift between zones. All wall-clock calculation goes through the Timezone setting, not the device clock.

## Budget verification

All dependencies are free and open source. None requires an account, a card, or a network service at runtime. Licences as declared by each package.

| Package | Purpose | Licence |
| --- | --- | --- |
| next, react, react-dom | Framework | MIT |
| drizzle-orm, drizzle-kit | ORM, migrations | Apache-2.0 / MIT |
| @libsql/client | SQLite driver | MIT |
| tailwindcss | Styling | MIT |
| radix-ui | Accessible UI behaviour | MIT |
| class-variance-authority, clsx, tailwind-merge | Styling helpers | Apache-2.0 / MIT |
| lucide-react | Icons | ISC |
| motion | Animation | MIT |
| @dnd-kit/* | Drag and drop | MIT |
| recharts | Charts | MIT |
| date-fns, @date-fns/tz | Dates | MIT |
| zod, react-hook-form, @hookform/resolvers | Validation, forms | MIT |
| zustand, idb-keyval | Client state, IndexedDB | MIT / Apache-2.0 |
| cmdk, sonner | Command palette, toasts | MIT |
| geist, @fontsource/instrument-serif | Fonts, bundled locally | SIL OFL |
| vitest, @playwright/test, eslint, typescript, tsx | Tooling | MIT / Apache-2.0 |
| @axe-core/playwright | Accessibility scans in tests only | MPL-2.0 |

**Notes on the stack**

- **shadcn/ui:** used as a pattern rather than through its CLI. `src/components/ui.tsx` is our own Tailwind skin on Radix primitives, which is what shadcn/ui is. Same cost (none), less generated code to maintain.
- **Service worker:** handwritten (`public/sw.js`) with no dependency, because the common PWA plugin depends on webpack while Next.js 16 builds with Turbopack by default.
- **Passwords:** Node's built-in `crypto.scrypt`, so no native hashing package is needed.
- **Fonts and icons:** bundled in the app, with no call to font or icon CDNs at runtime.
- **Security audit:** `npm audit --omit=dev` reports 0 vulnerabilities in what ships. `npm audit` reports 12 moderate advisories in development-only tooling (the ESLint TypeScript chain), which never runs in the app. The suggested `--force` fix is a breaking downgrade, so it was not applied.

**Downloads during setup:** `npm install` and the optional Playwright browsers (roughly 300 MB in total, used only for testing). All free.

## Hosting options

Checked in November 2026. Free tiers change, so **read the provider's current pricing page before signing up**. Nothing here has been activated, and no account was created.

| Option | Cost | Works with TaskFlow? | Limits |
| --- | --- | --- | --- |
| **Local machine** (intended) | Free | Yes, fully tested | Reachable only where the machine is |
| **Vercel Hobby + Turso free** | Free within limits | Should work; **not run end to end** | Details below |
| **Cloudflare Pages/Workers** | Free tier exists | **Not recommended.** Needs adapting for its runtime; not attempted | |

**Vercel Hobby.** Vercel's fair-use guidelines restrict Hobby to [non-commercial personal use](https://vercel.com/docs/limits/fair-use-guidelines). Third-party summaries list allowances such as [100 GB transfer and 1M function invocations a month, with no paid overage](https://deploywise.dev/blog/vercel-free-tier-limits-2026); the figures vary between sources, so check [the official Hobby page](https://vercel.com/docs/plans/hobby-plan). Serverless functions have no lasting disk, which is why a remote database is required.

**Turso free plan.** Sources agree on [about 500M row reads and 10M row writes a month](https://agentdeals.dev/vendor/turso), but disagree on storage ([5 GB](https://toolradar.com/tools/turso/pricing) versus [500 MB](https://dev.to/morinaga/three-ways-tursos-free-tier-limits-shaped-my-directory-site-data-model-2cjo)). None of the sources found states whether a card is required, so **this is unverified**. If signup asks for one, do not proceed.

TaskFlow fetches a whole snapshot per sync, so row reads scale with the amount of data times how often it syncs. Heavy use on a remote database consumes the read allowance much faster than local use, where it does not matter at all.

**The rule:** the app must remain fully usable if every external service disappears. It does, since local mode depends on none of them.

## Moving to PostgreSQL later

Timestamps are ISO strings, ids are UUIDs and all relations are explicit foreign keys, so the schema translates directly. It would need Drizzle's Postgres dialect in `src/db`, and regenerated migrations. No application logic depends on SQLite-specific behaviour beyond the `strftime` column defaults. This has not been attempted.

## AI

TaskFlow uses no AI model of any kind. The assistant and parser are deterministic rules, and the same input always gives the same result. There is no API key to configure, and no optional local model was added, because the rules cover the brief without one.
