# Deploying

The production server runs database migrations on start (`prodMigrations` in
`src/payload.config.ts`). Migration files live in `src/migrations/`.

Rules:

- **Never run `next dev` / `pnpm dev` against the production database.** Dev mode
  pushes schema changes directly and writes a `dev` row to `payload_migrations`.
  The production server then refuses to run migrations.
- Back up the database before every deploy that adds a migration.
- `pnpm build` needs `DATABASE_URL` (and the other `.env` values) available, because
  Next.js renders pages from the database at build time. Build on the VPS with the
  production `.env` in place.

## Back up (before every deploy with a migration)

aaPanel terminal on the VPS. Pass the password with `PGPASSWORD` (or a `~/.pgpass`
entry) so `pg_dump` doesn't stop at a password prompt:

```bash
PGPASSWORD='<db_password>' pg_dump -Fc -h 127.0.0.1 -U <db_user> -d <db_name> -f ~/sargamela-$(date +%F).dump
```

Check that the dump is real before going on. This must list tables such as
`participants`, `settings` and `payload_migrations`; an empty or failing listing means
there is no backup:

```bash
ls -lh ~/sargamela-$(date +%F).dump
pg_restore -l ~/sargamela-$(date +%F).dump | head -20
```

## Roll back

If a deploy goes wrong:

1. **Stop the site** (aaPanel → Node project → Stop), so nothing writes to the database.
2. Restore the backup:

   ```bash
   PGPASSWORD='<db_password>' pg_restore --clean --if-exists --no-owner -h 127.0.0.1 -U <db_user> -d <db_name> ~/sargamela-<date>.dump
   ```

3. **Redeploy the previous build** (check out the previous commit, `pnpm install`,
   `pnpm build`), then start the site. Restoring only the database is not enough: the new
   build would run its migrations again on start.

## Adopting migrations on prod (one time)

The production schema was created by dev-mode push, so `payload_migrations` only
holds a `dev` row. The first migration, `20261213_153548_baseline`, describes
that existing schema and must **not** run on prod. You mark it as already
applied instead.

Do this **before** you build and deploy the version that includes `src/migrations/`.
(If the `dev` row is still there, the new server prompts on start and exits.)

1. Back up the database (see "Back up" above) and check the dump.

2. Mark the baseline as applied (psql or aaPanel's database SQL tool), in one transaction:

   ```sql
   BEGIN;
   DELETE FROM payload_migrations WHERE name = 'dev';
   INSERT INTO payload_migrations (name, batch, created_at, updated_at) VALUES ('20261213_153548_baseline', 1, now(), now());
   COMMIT;
   ```

   Check: `SELECT name, batch FROM payload_migrations;` should return exactly one row,
   `20261213_153548_baseline | 1`.

3. Deploy as usual: `pnpm install`, `pnpm build`, then restart the Node project
   (`pnpm start`) in aaPanel.

4. Check the start-up log. It must **not** show `Migrating: 20261213_153548_baseline`.
   Later deploys log `Migrating: <name>` only for new migrations.

## Multi-event release (tenancy migration `20261213_160145_tenancy`)

This release makes the site multi-event. On start the server runs the tenancy migration,
which:

- creates the first event, **Sargamela 2026-27** (`sargamela-2026-27`, active, not locked);
- assigns every participant, competition category, competition item and page to it;
- copies the `Settings` and `SEO` globals (including grade system, social links, ticker
  news, program files and robots) into that event's `Event Settings` / `Event SEO`;
- makes category and page slugs unique per event instead of site-wide.

The old `Settings` / `SEO` globals are left in place. The whole migration runs in one
transaction: if any step fails, nothing is changed and the server logs the error.

Ship it together with the event-scoped reads (plan phases 1 and 2). After the migration,
admin edits must go to `Event Settings` / `Event SEO`, not the legacy globals.

### Freeze and back up

1. Pick a quiet time (not during a live fest). Tell admins to **stop editing** (results,
   settings, participants) until the deploy is checked. Edits made between the backup and
   the deploy are lost if you roll back.
2. Back up and check the dump (see "Back up").
3. If this is also the first deploy with migrations, do "Adopting migrations on prod" first.

### Deploy

`pnpm install`, `pnpm build`, restart the Node project. The start-up log must show:

```
Migrating: 20261213_160145_tenancy
tenancy migration: created event sargamela-2026-27 (id 1)
tenancy migration: assigned 6 participants row(s) to the event
... copied 1 row(s) settings -> event_settings
... copied 1 row(s) seo -> event_seo
Migrated:  20261213_160145_tenancy
```

(The counts are the prod numbers at the time of the rehearsal; yours may differ.)

### Check after deploy

```sql
SELECT name, batch FROM payload_migrations;                    -- baseline | 1, tenancy | 2
SELECT id, slug, is_active, locked FROM events;                -- 1 row: sargamela-2026-27 | t | f
SELECT count(*) FROM participants WHERE tenant_id IS NULL;     -- 0 (same for competition_categories, competition_items, pages)
SELECT fest_name, tenant_id FROM event_settings;               -- same fest name as the Settings global, tenant 1
SELECT key, grade, group_points, individual_points FROM event_settings_grade_system ORDER BY _order;
SELECT site_name, tenant_id FROM event_seo;                    -- same site name as the SEO global, tenant 1
```

Then open the home page, the live screen and `/api/fest/scoreboard`; they must look the
same as before. Log in to the admin and check that **Events** lists the event and **Event
Settings** opens it. If anything is off, follow "Roll back".

### Rehearsal checklist (on a local copy, before touching prod)

1. Restore a fresh prod dump into a scratch database (e.g. `sargamela_rehearsal`).
2. Apply the baseline adoption SQL above (in `BEGIN; ... COMMIT;`).
3. Build with `DATABASE_URL` pointing at the scratch database, then
   `NODE_ENV=production next start -p 3100`. The log must show the tenancy migration as above.
4. Run the "Check after deploy" queries. Also check that every pre-existing table has the
   same row count as before, and that `event_settings` / `event_seo` and their array
   tables match the legacy `settings` / `seo` rows.
5. `curl` the home page and `/api/fest/scoreboard`: both 200.
6. Restart the server once more: the log must not show any `Migrating:` line.
7. Stop the server and drop the scratch database.

The migration's `down` only works while there is a single event (slugs must be unique
site-wide again). It refuses to run otherwise. In practice, roll back with the backup.

## Later schema changes (developers)

1. Change the collections or globals, then run `pnpm payload migrate:create <name>` and commit the new file in `src/migrations/`.
2. Deploy as above (back up first). The server applies the new migrations when it starts.
