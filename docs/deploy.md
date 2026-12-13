# Deploying

The production server runs database migrations on start (`prodMigrations` in
`src/payload.config.ts`). Migration files live in `src/migrations/`.

Rules:

- **Never run `next dev` / `pnpm dev` against the production database.** Dev mode
  pushes schema changes directly and writes a `dev` row to `payload_migrations`.
  The production server then refuses to run migrations.
- Back up the database before every deploy that adds a migration.

## Adopting migrations on prod (one time)

The production schema was created by dev-mode push, so `payload_migrations` only
holds a `dev` row. The first migration, `20261213_153548_baseline`, describes
that existing schema and must **not** run on prod. You mark it as already
applied instead.

Do this **before** you build and deploy the version that includes `src/migrations/`.

1. Back up the database (aaPanel terminal on the VPS):

   ```bash
   pg_dump -Fc -h 127.0.0.1 -U <db_user> -d <db_name> -f ~/sargamela-$(date +%F).dump
   ```

2. Mark the baseline as applied (psql or aaPanel's database SQL tool):

   ```sql
   DELETE FROM payload_migrations WHERE name = 'dev';
   INSERT INTO payload_migrations (name, batch, created_at, updated_at) VALUES ('20261213_153548_baseline', 1, now(), now());
   ```

   Check: `SELECT name, batch FROM payload_migrations;` should return exactly one row,
   `20261213_153548_baseline | 1`.

3. Deploy as usual: `pnpm install`, `pnpm build`, then restart the Node project
   (`pnpm start`) in aaPanel.

4. Check the start-up log. It must **not** show `Migrating: 20261213_153548_baseline`.
   Later deploys log `Migrating: <name>` only for new migrations.

If something goes wrong, stop the site and restore the backup:

```bash
pg_restore --clean --if-exists --no-owner -h 127.0.0.1 -U <db_user> -d <db_name> ~/sargamela-<date>.dump
```

## Later schema changes (developers)

1. Change the collections or globals, then run `pnpm payload migrate:create <name>` and commit the new file in `src/migrations/`.
2. Deploy as above (back up first). The server applies the new migrations when it starts.
