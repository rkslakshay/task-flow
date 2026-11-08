# Database schema

SQLite through the libSQL driver, with Drizzle ORM. Source of truth: [`src/db/schema.ts`](src/db/schema.ts). Migrations live in [`drizzle/`](drizzle/) and apply automatically on first database access.

**Conventions:** ids are UUIDs (client-generated where offline creation needs it); timestamps are ISO-8601 UTC text; calendar days are `YYYY-MM-DD` text; foreign keys are enforced; WAL journal mode is enabled for local files.

## Relationships

```
users ─┬─< sessions
       ├─< projects ──────┐
       ├─< categories ──┐ │
       ├─< labels ──┐   │ │ (set null when the project or category is deleted)
       ├─< tasks >──┼───┴─┘
       │    ├─ parent_id → tasks (subtasks, cascade)
       │    ├─< checklist_items (cascade)
       │    └─< task_labels >── labels (many to many, cascade)
       ├─< habits ─< habit_logs (cascade)
       ├─< focus_sessions >── tasks (set null, so history survives)
       ├─< goals ─┬─< milestones (cascade)
       │          └─< goal_projects >── projects (many to many, cascade)
       ├─< notifications
       └─< activity
```

Deleting a user cascades to everything they own.

## Tables

### Identity

| Table | Key columns |
| --- | --- |
| `users` | `id`, `email` (unique), `name`, `password_hash`, `recovery_hash`, `settings` (JSON, including saved views), `data_version` (rises with every change; lets devices skip unchanged downloads) |
| `sessions` | `id` (SHA-256 of the token), `user_id`, `expires_at`, `user_agent` |
| `login_attempts` | `key`, `count`, `window_start`, for throttling |

### Work

| Table | Key columns |
| --- | --- |
| `tasks` | `id`, `user_id`, `project_id`, `category_id`, `parent_id`, `title`, `description`, `status` (`todo`, `in_progress`, `in_review`, `done`), `priority` (0 to 4), `start_at`, `due_at`, `timed`, `estimate_minutes`, `actual_minutes`, `recurrence` (JSON), `reminder_minutes`, `position`, `inbox`, `completed_at`, `archived_at` |
| `checklist_items` | `id`, `task_id`, `text`, `done`, `position` |
| `task_labels` | `task_id`, `label_id` (composite key) |
| `projects` | `id`, `user_id`, `name`, `description`, `color`, `icon`, `deadline`, `archived_at` |
| `labels`, `categories` | `id`, `user_id`, `name`, `color` |

`timed = false` means the dates are all-day, stored at `T00:00:00.000Z` and read as plain dates so they do not move across timezones.

### Growth

| Table | Key columns |
| --- | --- |
| `habits` | `id`, `user_id`, `name`, `color`, `icon`, `frequency`, `weekly_target`, `reminder_time`, `archived_at` |
| `habit_logs` | `habit_id`, `date` (composite key, so a day can only count once) |
| `focus_sessions` | `id`, `user_id`, `task_id`, `kind`, `planned_seconds`, `actual_seconds`, `completed`, `started_at`, `ended_at` |
| `goals` | `id`, `user_id`, `title`, `description`, `target_date`, `color`, `status` |
| `milestones` | `id`, `goal_id`, `title`, `due_date`, `done_at`, `position` |
| `goal_projects` | `goal_id`, `project_id` (composite key) |

### System

| Table | Key columns |
| --- | --- |
| `notifications` | `id`, `user_id`, `type`, `title`, `body`, `href`, `dedupe_key` (unique per user), `read_at`, `dismissed_at`, `created_at` |
| `activity` | `id`, `user_id`, `verb`, `entity`, `entity_id`, `title`, `created_at` |

Dismissing a notification is a soft delete. The dedupe key has to survive, or a dismissed reminder would fire again.

## Security

| Concern | Approach |
| --- | --- |
| Passwords and recovery keys | scrypt (N=2^15, r=8, p=1) with a random salt per secret; parameters stored with the hash |
| Session tokens | 256-bit random; only a SHA-256 hash is stored, so a leaked database does not expose live sessions |
| Session cookie | `HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS; 30 days, sliding |
| Data isolation | Every statement filters by `user_id`; references to other records (project, parent, label, goal) are checked for ownership before use |
| Validation | Every command passes a strict zod schema on the server, regardless of what the client did |
| Cross-site requests | `SameSite=Lax`, plus an Origin check on every state-changing request |
| Brute force | 10 failures per account in 15 minutes, for both sign-in and recovery. Unknown emails take the same time to reject |
| Password change or reset | Ends other sessions |
| Backups | Contain no password or session data |
| Headers | `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` |

**At rest:** the SQLite file is not encrypted. Anyone with access to the file can read tasks, though not passwords. Protect it with your operating system's disk encryption if that matters to you.

## Changing the schema

1. Edit `src/db/schema.ts`.
2. Run `npm run db:generate` to create a migration in `drizzle/`.
3. It applies automatically on next start, or run `npm run db:migrate`.

Back up first: `npm run db:backup`.
