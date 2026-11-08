# Setup guide

## Run it locally (the intended setup)

You need [Node.js](https://nodejs.org) 20.9 or newer, which is free. Nothing else is required: no database server, no accounts, no API keys, no `.env` file.

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

Then open <http://localhost:3000>.

On first use the app creates `data/taskflow.db` and applies migrations by itself. Data persists across restarts.

For development with hot reload use `npm run dev`. The service worker only runs in production builds, so test offline behaviour with `npm start`.

### Your recovery key

TaskFlow sends no email, because a reliable email service would be an external dependency. When you register you are shown a **recovery key once**. It is the only way to reset a forgotten password, so save it somewhere safe. You can generate a new one in Settings while signed in.

If you lose both the password and the key, the data is still in the database file, but there is no built-in way back into that account.

## Install as an app

- **Desktop Chrome or Edge:** open TaskFlow, then use the install icon in the address bar.
- **Android Chrome:** menu, then *Add to Home screen* or *Install app*.
- **iPhone Safari:** Share, then *Add to Home Screen*.

Browsers only allow installing and service workers on `https://` or `localhost`. Using TaskFlow from a phone against a server on your computer's network address (for example `http://192.168.1.20:3000`) works as a normal web page, but **cannot be installed or work offline**, because that address is not a secure context. Installation on a phone needs an HTTPS deployment (see below).

## Backups

Two independent methods:

1. **In the app:** Settings, then *Download backup*. A JSON file containing your account's data, without passwords. Restore through *Import or restore*; "Replace" is atomic, so an invalid file changes nothing.
2. **Whole database:** `npm run db:backup` writes a consistent copy of the database to `backups/`, safely, even while the app runs. To restore, stop the app, copy it over `data/taskflow.db` and delete any `-wal` and `-shm` files next to it.

The database file is your data. Keep a copy somewhere other than this machine.

## Configuration (all optional)

Copy `.env.example` to `.env.local`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `file:./data/taskflow.db` | Database location |
| `DATABASE_AUTH_TOKEN` | none | Only for a remote libSQL database |

## Optional free hosting

Local use has no limits and no costs. Hosting is only needed to reach TaskFlow from other devices over the internet, and it adds third-party terms you should read yourself. **This path is prepared for but was not run end to end**, because it needs accounts in your name. See [ZERO_COST_ARCHITECTURE.md](ZERO_COST_ARCHITECTURE.md#hosting-options) for limits.

Serverless hosts have no lasting disk, so the SQLite file cannot live there. The usual pairing is a host plus a remote libSQL database:

1. Create a free database on Turso without entering any payment details. If a card is demanded, stop: that breaks the zero-cost rule.
2. Deploy to Vercel's Hobby plan (personal, non-commercial use only).
3. Set `DATABASE_URL` to the `libsql://` URL and `DATABASE_AUTH_TOKEN` to the token.

Never enable billing or paid add-ons. If either service reaches its free limit, it should fail rather than charge, but confirm that in their current terms before relying on it.

A simple alternative with no third parties: leave a home computer or an old laptop running `npm start`, and reach it on your own network.

## Testing

```bash
npm run verify
```

Browser tests need a one-time, free download of Chromium, Firefox and WebKit:

```bash
npx playwright install chromium firefox webkit
```

```bash
npm run build
```

```bash
npm run test:e2e
```

End-to-end tests use their own throwaway database (`data/e2e-test.db`) and never touch your data.

## Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| Port 3000 in use | Run `npx next start -p 3001` |
| "Too many attempts" at sign-in | 10 failures in 15 minutes for an account. Wait it out |
| Old version after updating | Close all TaskFlow tabs and reopen; the service worker updates in the background |
| Sign-in fails over plain `http://` on a network address | Should work; the secure-cookie flag is only set on HTTPS. Check that the browser accepts cookies |
| No system notifications | Allow them in Settings and in the browser's site settings. They also need the app open; see the limitations in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) |
| `SQLITE_BUSY` under heavy parallel scripts | Only one process should write at a time. Stop other scripts using the same database |
