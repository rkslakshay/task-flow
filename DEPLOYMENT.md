# Deployment (Vercel + Turso, free tiers)

> **Status:** prepared, not yet deployed. The database layer has been **verified against a real, disposable Turso database** (December 2026; see [Verified on Turso](#verified-on-turso)). Nothing has run on Vercel yet: everything about Vercel below comes from its documentation and is marked as such. **No Vercel project and no production database exist yet**, and automatic deployment stays off until you decide otherwise. The hosting support this guide describes (the remote database client, the hosted-mode safeguards and `vercel.json`) is in the local working copy only. As of December 2026 it is **not yet on GitHub `main`**, which Vercel builds from. See step 1 of [Before the first deployment](#before-the-first-deployment).

TaskFlow runs locally with no services at all. This guide is only for putting a copy online so friends can use it without installing anything, at no cost.

## Architecture

```
Browser ──HTTPS──► Vercel (Hobby): Next.js pages + API route functions
                         │  @libsql/client/web over HTTPS
                         ▼
                   Turso (free): one SQLite-compatible database
```

- The same app as locally: no feature is removed or mocked. Data lives in Turso instead of `data/taskflow.db`; your local database is never copied up.
- Sessions, rate limits and all user data are in the database, so any function instance can serve any request. Nothing relies on process memory or the server's disk.
- The service worker (offline use, install as an app) needs HTTPS, which Vercel provides.

## Verified on Turso

Tested with `npm run test:remote` and the probes in `tests/remote/` against a disposable database in Turso's Mumbai region (aws-ap-south-1), from a PC in India. Details in [DATABASE_SETUP.md](DATABASE_SETUP.md).

| Area | Result |
| --- | --- |
| Driver | **VERIFIED**: HTTP client; 0 native modules loaded on the remote path |
| Migrations | **VERIFIED**: fresh migrate, identical schema, no-op re-run, atomic failure, safe concurrent attempts, all refusal checks |
| Foreign keys | **VERIFIED** enforced on this database; explicit deletes leave no orphans regardless |
| Concurrency | **VERIFIED**: ~60 concurrent operations, none lost or duplicated, no busy errors or retries needed |
| Idle transactions | **VERIFIED**: rolled back after ~10 s idle; the error is treated as retryable |
| Seeding | **VERIFIED**: confirmation required, repeatable with identical totals, other accounts untouched |
| Sign-up, sign-in, sessions | **VERIFIED**: invite code enforced, closed by default, sessions shared across clients, logout and password reset invalidate sessions, demo accounts protected |
| Rate limiting | **VERIFIED**: counters exact across clients; 25 simultaneous guesses: exactly the allowed number get through (10 per account, 20 per address) |
| Authorization | **VERIFIED**: another account cannot update, delete or take over a record |
| Backup/restore | **VERIFIED** up to 175 tasks: export scoped to the user, atomic restore, invalid file and >4 MB body rejected with nothing changed |
| Production server | **VERIFIED** locally: a production build served from this PC against Turso passed 13 end-to-end HTTP checks, with no server errors and no secret in its logs |
| The build | **VERIFIED LOCALLY** (Windows): builds without any database connection; every app route is rendered per request. The Linux build Vercel uses is **NOT VERIFIED** |

### Latency (measured from this PC to Mumbai)

A single query takes about 100 to 220 ms here, depending on the connection. Signing in took 0.7 to 0.9 s, loading all of a demo persona's data 0.4 to 1.9 s, and saving one change about 1 s. Ten changes in one request took 7 s, and restoring 175 tasks 116 s, because each change is several sequential round trips.

On Vercel the function should run **in the same region as the database**: Vercel's default function region is Washington, D.C. (`iad1`), which would add an intercontinental round trip to every query. A Hobby project can choose one region (**INSPECTED ONLY**: Vercel documentation); for a database in aws-ap-south-1 that is Mumbai (`bom1`). The repository's [`vercel.json`](vercel.json) already sets `"regions": ["bom1"]`; after importing, check **Settings → Functions → Function Regions** shows Mumbai. Latency from Vercel's Mumbai region to Turso is **NOT VERIFIED**.

## Environment variables

Set these in the Vercel project (**Settings → Environment Variables**). Names only; never commit values.

**Scopes:** set each variable for **Production**. Set them for **Preview** too only if you will make preview deployments, ideally pointing at a separate database. **Never tick Development** for any of them. Development-scoped variables are what `vercel env pull` writes into `.env.local`, which Next.js loads automatically. The production database and its token would then be used by `npm run dev` and `npm start` on your computer.

| Name | Required | Value |
| --- | --- | --- |
| `DATABASE_URL` | yes | `libsql://<database>-<org>.turso.io` (must be `libsql://`, `https://` or `wss://`; see below) |
| `DATABASE_AUTH_TOKEN` | yes, for Turso | a Turso token for that database (secret). See [Authless libSQL servers](#authless-libsql-servers) for the one case without a token. |
| `TASKFLOW_REGISTRATION_INVITE_CODE` | for sign-ups | a code you give friends (secret). Without it (or with `TASKFLOW_REGISTRATION=closed`), nobody can create an account on a remote database. |
| `TASKFLOW_REGISTRATION` | no | `closed` to stop sign-ups; existing accounts still work |
| `TASKFLOW_DEMO_MODE` | for the public demo | `on` to allow one-click entry to the shared demo accounts, which are read-only. Off by default on Vercel. |
| `TASKFLOW_HOSTED` | **yes** | `1`. Marks the deployment as hosted, so it refuses to run without a valid remote database (see below). Required on Vercel Production and Preview, and on any other host. |

There are no other secrets: sessions use random tokens stored as hashes, so no signing key is needed. Nothing uses the `NEXT_PUBLIC_` prefix, so no variable reaches the browser.

### A hosted copy never falls back to a local database

Run locally, TaskFlow uses `data/taskflow.db` when `DATABASE_URL` is unset. A hosted copy must not: on Vercel that file would sit on a temporary disk, and every account and change would quietly disappear. So when TaskFlow runs as a hosted deployment, `DATABASE_URL` must be a remote database, or TaskFlow refuses to start a database connection at all.

- **Counts as hosted:** any server where `TASKFLOW_HOSTED=1` (also `true` or `on`). As a second line of defence, also Vercel production and preview deployments, recognised by Vercel's own `VERCEL` and `VERCEL_ENV` system variables. If `VERCEL` is set but `VERCEL_ENV` is missing, TaskFlow treats it as hosted.
- **Why `TASKFLOW_HOSTED=1` is still required on Vercel:** Vercel describes `VERCEL` as an indicator that system environment variables "have been exposed". Exposure depends on the project setting **Enable access to System Environment Variables** (Vercel documentation, December 2026; its default and its effect on these two variables are not stated there, and not yet observed on a real deployment). If that setting were off, TaskFlow would not know it is hosted, and a missing or local `DATABASE_URL` would fall back to a SQLite file on the function's temporary disk. Only the explicit variable closes that gap. Keep the setting on as well.
- **Not hosted:** `npm run dev`, `npm start`, the tests, the screenshot script, the `db:*` scripts on your computer, and `vercel dev` or pulled development settings (`VERCEL_ENV=development`).
- **Refused when hosted:** `DATABASE_URL` missing or blank, a local file (`file:` or `:memory:`), a value that is not a URL, a URL with no host, an unencrypted `http://` or `ws://` URL, any other kind of database, and `tls=0`.
- **What you see:** every page and API request fails with a plain "Internal server error". Nothing is written anywhere, and the server never opens the database. The function log names the problem, for example "DATABASE_URL is not set" or "DATABASE_URL points to a local SQLite file", without repeating any part of the value. A valid hosted setting logs `[taskflow] database: remote <host>` once per instance, with the host only and never the token.
- **Previews:** preview deployments count as hosted. If you use them, give the Preview environment `TASKFLOW_HOSTED=1` and its own `DATABASE_URL` and `DATABASE_AUTH_TOKEN`, ideally a separate database. Without a database setting, previews fail closed.
- **Not checked:** `next build` does not open the database, so a missing setting is only reported once the deployment is visited. Check one page right after each deploy. `DATABASE_AUTH_TOKEN` is not checked here either: the client only sends it with the first query, so a missing, expired or wrong token shows up then, as "Internal server error".

### Authless libSQL servers

Turso always needs `DATABASE_AUTH_TOKEN`. A self-hosted libSQL server that runs without authentication is the one exception. There, leave `DATABASE_AUTH_TOKEN` **unset** rather than empty: an empty value is still sent, as an empty token. The app connects without it. However, `scripts/migrate.mts` and `scripts/seed.mts` refuse any remote database without a token, so such a server must be migrated some other way. This setup is not tested and not covered by this guide.

## Before the first deployment

All on your own computer, in the project folder. Never paste tokens into chats or commit them. Do these **in order**: the database must exist and be migrated **before** the first deployment, because a hosted copy never creates or migrates its database itself.

1. **Put the hosting work on GitHub `main`.** Vercel builds whatever `main` points to on GitHub. As of December 2026 that commit does not contain the hosting support (see the status note at the top), so deploying it would put the earlier local-only app online. Commit the work and update `main` first, then check on GitHub that `main` contains `vercel.json`.
2. **Compatibility check (done in Phase 3).** A disposable Turso database was created and `npm run test:remote` passed against it; see [Verified on Turso](#verified-on-turso). To repeat it, put the disposable database in `.env.remote-test` (`DATABASE_URL`, `DATABASE_AUTH_TOKEN`, and `TASKFLOW_DISPOSABLE_DB_HOST` set to its host; see [DATABASE_SETUP.md](DATABASE_SETUP.md#remote-integration-tests-opt-in)), migrate it, then run the suite. Delete that database afterwards.
3. **Create the production database** (for example `taskflow-production`) in aws-ap-south-1, and a token for that database only. It must be a **different database** from the disposable test one, and the remote tests refuse any database whose name suggests production.
4. **Migrate it** from your computer (**required**). The scripts read `DATABASE_URL` and `DATABASE_AUTH_TOKEN` from the environment; use a separate, Git-ignored file such as `.env.turso-production`, loaded only for these commands:
   ```bash
   npx tsx --env-file=.env.turso-production scripts/migrate.mts --remote --confirm-host=<production-host>
   ```
   Without this, sign-in and every request that reads data fail with "Internal server error" ("no such table" in the function log).
5. **Seed it** (**optional**, only for the five shared demo personas). Skip it if you don't want the demo online; ordinary accounts don't need it. The seed refuses a database that is not fully migrated.
   ```bash
   npx tsx --env-file=.env.turso-production scripts/seed.mts --remote --confirm-host=<production-host>
   ```
   Seeding takes several minutes over a home connection.

**Never** put remote settings in `.env`, `.env.local`, `.env.production` or `.env.production.local`, and never pull them there with `vercel env pull`. Next.js loads those files automatically, so `npm run dev` or `npm start` on your computer would quietly use that database.

## Vercel project

1. Sign in to Vercel with GitHub, **Hobby** plan. Do not start a Pro trial or add a payment method.
2. **Add New → Project**, import `rkslakshay/task-flow`. Framework: Next.js (detected). Build and output settings: defaults. Production branch: `main`.
3. **Settings → Functions → Function Regions:** confirm Mumbai (`bom1`), which `vercel.json` requests. Hobby allows one region.
4. Add the [environment variables](#environment-variables) **before the first build**, on the import screen itself if possible: `TASKFLOW_HOSTED=1`, `DATABASE_URL` and `DATABASE_AUTH_TOKEN` at least, for Production (and Preview only if needed), never Development. Leave **Enable access to System Environment Variables** on.
5. Deploy, only once the database is migrated and `main` contains the hosting work. The commit deployed is whatever `main` points to on GitHub.

[`vercel.json`](vercel.json) sets `"git": { "deploymentEnabled": false }`, so pushes to GitHub **do not** deploy anything (Vercel documents this setting under *Git configuration*; **INSPECTED ONLY**, not yet observed on Vercel). Note that the import screen's own **Deploy** button still deploys once, so import only when you intend to. Later deployments are deliberate: the Vercel CLI (`npx vercel --prod`) or, once you approve automatic deploys, changing that setting to `true`.

## Each later release

1. If the release adds a migration, run `npx tsx --env-file=.env.turso-production scripts/migrate.mts --remote --confirm-host=<host>` **before** deploying.
2. Push to `main`, then deploy deliberately (see above). With automatic deploys left off, a push alone changes nothing online.

## Sharing with friends

- Give them the URL and the invite code (`TASKFLOW_REGISTRATION_INVITE_CODE`). Each friend's account is private.
- With `TASKFLOW_DEMO_MODE=on`, the five demo personas are open to anyone with the URL. They are **shared and read-only**: visitors can explore every screen, search, filter and download a backup, but the server refuses every change (tasks, projects, habits, goals, settings, imports, password, deletion) with 403, so the next visitor always sees the seeded data. Accounts friends register with the invite code are private and fully editable.
- Change the invite code at any time; existing accounts are unaffected.

## Free-tier limits (checked December 2026; recheck before creating anything)

| | Free allowance (per month) | When exceeded |
| --- | --- | --- |
| **Vercel Hobby** (personal, non-commercial use only) | 1M function invocations, 4 h active CPU, 100 GB data transfer, 5,000 image transformations; functions up to 300 s and 2 GB | the project is **paused** until the next 30-day window; no charge |
| **Turso free** | 100 databases, 5 GB storage, 500M rows read, 10M rows written; 1-day point-in-time restore; no card needed | the databases are **blocked** until the next month or an upgrade; no automatic charge |

A small group of friends uses a tiny fraction of this. Neither provider guarantees the free tier forever.

## Security notes

- Passwords: scrypt. Sessions: random tokens stored as SHA-256 hashes, `HttpOnly`, `Secure` (HTTPS), `SameSite=Lax`, 30-day sliding expiry; logout and password reset end sessions.
- Every write checks the request's origin; every query is scoped to the signed-in user and every referenced id is checked for ownership.
- Sign-in and recovery failures are limited per address (20 per 15 minutes) and per account (10 per 15 minutes; shared demo accounts are exempt from the per-account lock so strangers can't lock them). Sign-up attempts with an invite code are limited to 10 per address per hour. Counters live in the database, and each attempt is claimed with one atomic statement before the password is checked, so simultaneous requests can't exceed the limit.
- The address used for rate limiting is the first entry of `x-forwarded-for`. Vercel sets that header itself from the connection and replaces any value a client sends (**INSPECTED ONLY**: Vercel documentation), so it is trustworthy when Vercel is the outermost layer. Putting another proxy or CDN in front of Vercel would make every visitor look like that proxy.
- API responses are `no-store`; the service worker never caches `/api`.
- Errors shown to users are generic; details go only to the server log.

## Turning it off

- **Pause sign-ups:** set `TASKFLOW_REGISTRATION=closed` and redeploy.
- **Take the site down:** Vercel → project → **Settings → Advanced → Delete Project** (or pause it).
- **Revoke database access:** in Turso, invalidate the database's tokens (dashboard, or `turso db tokens invalidate <database>`); the app then can't connect.
- **Delete a test database:** Turso dashboard → the database → **Settings** → **Delete database**, then delete `.env.remote-test` (or its lines).
- **Rollback:** redeploy an earlier deployment from the Vercel dashboard (**Deployments → … → Promote**). Database rollback: Turso point-in-time restore (last 24 hours on the free plan).

Your local install, `data/taskflow.db`, its backups and the Git history are not involved in any of these.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Every page errors with "Internal server error" | `DATABASE_URL` missing, local or not a valid remote URL (the log says "TaskFlow is running as a hosted deployment, but …"; see [A hosted copy never falls back to a local database](#a-hosted-copy-never-falls-back-to-a-local-database)), or `DATABASE_AUTH_TOKEN` missing or wrong; check the Vercel function logs |
| "no such table" in the logs | the production database was not migrated: run `db:migrate -- --remote ...` |
| Sign-up says "New accounts are not being accepted" | no `TASKFLOW_REGISTRATION_INVITE_CODE` set (remote databases are closed by default) |
| Demo page says the demo isn't available | `TASKFLOW_DEMO_MODE` is not `on` |
| Import says the file is too large | above 4 MB on Vercel; restore it on a local install instead |
| Everything is slow (seconds per click) | the function region is far from the database; set it to the database's region |
| Backup download fails for a very large account | Vercel limits a response to 4.5 MB; export on a local install |

## Known limitations (December 2026)

- Each saved change is several sequential database round trips, so speed depends on the distance between the function and the database. Close together should be fast; this has not been measured on Vercel.
- A restore runs as one transaction of many round trips. It completed for 175 tasks from a PC in India (116 s); much larger accounts, or a slow link, risk an idle gap long enough for Turso to roll it back (safely: nothing changes, and it can be retried).
- Vercel limits requests and responses to 4.5 MB, so very large imports and exports need a local install.
- The Linux production build has not been run locally (no Docker or WSL here); Vercel's own build will be the first Linux build.
- **WebKit offline test.**
  - **Before Phase 3.8.6 (historical):** the WebKit browser test of offline editing and reloading (`tests/e2e/app.spec.ts`, "PWA and offline") failed about 3 times in 10 repeated runs, on the committed code too.
  - **Phase 3.8.6 (current):** traced the failures to a real race. The browser's offline copy was saved 250 ms after a change, so a reload in that window could lose it. The fix starts the save immediately and saves again before the page closes. The test now waits for the app's own "saved on this device" signal (`data-saved`) before reloading.
  - **Afterwards:** the test passed 26 of 26 repeated WebKit runs under deliberate extra CPU load, run as two batches. The first batch passed 14 before reaching its time budget with 10 not started; the second passed all 12. The full browser suite then passed 178 of 178 with no retries.
  - **Status:** that fix is in the working tree and not yet committed. The 3-in-10 figure still applies to the last commit. The test has not been re-run since Phase 3.8.6, and it is not deployment-specific.
