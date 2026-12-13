# Deploying

Migration files live in `src/migrations/`. Apply them with `pnpm payload migrate`
**before** `pnpm build`: the build renders pages from the database, so it needs the new
schema. The server also runs any pending migrations on start (`prodMigrations` in
`src/payload.config.ts`), but never during `pnpm build` (the old site may still be serving
then).

Deploy order for a release with migrations: **stop the site → back up → `pnpm install` →
`pnpm payload migrate` → `pnpm build` → start the site.** If you forget the migrate step,
`pnpm build` fails (e.g. `column ... tenant_id does not exist`) without changing the
database: run the migrate step and build again.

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

Check that the dump is real before going on. The file must not be empty, and the
listing must show table data (about 60 tables, including `participants`, `settings` and
`payload_migrations`). An empty or failing listing means there is no backup:

```bash
ls -lh ~/sargamela-$(date +%F).dump
pg_restore -l ~/sargamela-$(date +%F).dump | grep -c "TABLE DATA"
pg_restore -l ~/sargamela-$(date +%F).dump | grep "TABLE DATA public \(participants\|settings\|payload_migrations\) "
```

## Roll back

If a deploy goes wrong:

1. **Stop the site** (aaPanel → Node project → Stop), so nothing writes to the database.
2. Empty the schema, then restore the backup into it. Do **not** use
   `pg_restore --clean`: it only drops objects that are in the dump, so tables and types a
   migration added (e.g. `events`, `enum_event_*`) survive, block the restore of `media`,
   and make the next deploy fail with `type ... already exists`.

   Run as `<db_user>` (the owner of `<db_name>` in aaPanel). If the schema ends up owned
   by another role, also run `GRANT ALL ON SCHEMA public TO <db_user>;`.

   ```bash
   PGPASSWORD='<db_password>' psql -h 127.0.0.1 -U <db_user> -d <db_name> -v ON_ERROR_STOP=1 \
     -c 'BEGIN; DROP SCHEMA public CASCADE; CREATE SCHEMA public; COMMIT;'
   PGPASSWORD='<db_password>' pg_restore --no-owner --no-acl -h 127.0.0.1 -U <db_user> -d <db_name> ~/sargamela-<date>.dump
   echo $?   # must be 0
   ```

   Check: `SELECT name, batch FROM payload_migrations;` shows what it showed at backup time,
   and `SELECT count(*) FROM information_schema.tables WHERE table_name LIKE 'event%';` is 0
   if you are rolling back the multi-event release.

3. **Redeploy the previous build** (check out the previous commit, `pnpm install`,
   `pnpm build`), then start the site. Restoring only the database is not enough: the new
   build would run its migrations again on start.

## Adopting migrations on prod (one time)

The production schema was created by dev-mode push, so `payload_migrations` only
holds a `dev` row. The first migration, `20261213_153548_baseline`, describes
that existing schema and must **not** run on prod. You mark it as already
applied instead.

Do this **before** you build and deploy the version that includes `src/migrations/`.
(If the `dev` row is still there, `pnpm payload migrate` and the new server prompt and exit.)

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

3. Deploy in the order above (stop, `pnpm install`, `pnpm payload migrate`, `pnpm build`,
   start).

4. The migrate output must **not** show `Migrating: 20261213_153548_baseline`. It shows
   `Migrating: <name>` only for new migrations.

## Multi-event release (tenancy migration `20261213_160145_tenancy`)

This release makes the site multi-event. `pnpm payload migrate` runs the tenancy migration,
which:

- creates the first event, **Sargamela 2026-27** (`sargamela-2026-27`, active, not locked);
- assigns every participant, competition category, competition item and page to it;
- copies the `Settings` and `SEO` globals (including grade system, social links, ticker
  news, program files and robots) into that event's `Event Settings` / `Event SEO`;
- makes category and page slugs unique per event instead of site-wide.

The old `Settings` / `SEO` globals are left in place. The whole migration runs in one
transaction: if any step fails, nothing is changed and the command prints the error.

Ship it together with the event-scoped reads (plan phases 1 and 2). After the migration,
admin edits must go to `Event Settings` / `Event SEO`, not the legacy globals.

### Freeze and back up

1. Pick a quiet time (not during a live fest). Tell admins to **stop editing** (results,
   settings, participants) until the deploy is checked. Edits made between the backup and
   the deploy are lost if you roll back.
2. **Stop the site** (aaPanel → Node project → Stop). The old code must not run against the
   new schema.
3. Back up and check the dump (see "Back up").
4. If this is also the first deploy with migrations, do the SQL step of "Adopting migrations
   on prod" now.

### Deploy

`pnpm install`, then `pnpm payload migrate`, then `pnpm build`, then start the Node
project. The migrate output must show:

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
3. Take a backup of the scratch database with the "Back up" commands and check it.
4. With `DATABASE_URL` pointing at the scratch database: `NODE_ENV=production pnpm payload migrate`
   (output shows the tenancy migration), then `pnpm build` (exit 0, `payload_migrations`
   unchanged by the build), then `NODE_ENV=production next start -p 3100` (log shows no
   `Migrating:` line).
5. Run the "Check after deploy" queries. Also check that every pre-existing table has the
   same row count as before, and that `event_settings` / `event_seo` and their array
   tables match the legacy `settings` / `seo` rows.
6. `curl` the home page and `/api/fest/scoreboard`: both 200.
7. Stop the server and rehearse "Roll back" step 2 with the backup from step 3:
   `pg_restore` exits 0, `payload_migrations` is back to the baseline row only, no
   `event*` tables or `enum_event_*` types remain, row counts equal the backup.
8. Start the server again: the log shows `Migrating: 20261213_160145_tenancy` (prodMigrations
   on start) and the pages return 200. This proves the restored database is clean.
9. Stop the server and drop the scratch database.

The migration's `down` only works while there is a single event (slugs must be unique
site-wide again). It refuses to run otherwise. In practice, roll back with the backup.

## Subdomains, proxy and TLS

(Menu names below follow aaPanel's current English UI; they can differ slightly between versions.)

Each Sargamela event can have its own hostname (for example `2026.sargamela.elabins.com`).
One Next/Payload app serves all of them. nginx (managed by aaPanel) terminates TLS and
forwards every request to the app on `127.0.0.1:3000`, telling it which hostname the visitor
used. The app then picks the event for each request, in this order:

1. **Preview cookie**, only for a logged-in admin (see "Admin preview" below).
2. **Request host**: the hostname is matched against the **Domains** of every event.
3. **The active event** (what the bare/main domain shows, and the fallback for any host that
   matches no event).

What the app reads (`src/utilities/events/forwardedHeaders.ts`): `X-Forwarded-Host` (first
entry) before `Host`, and `X-Forwarded-Proto` (first entry). So nginx must **set** these
headers itself (overwrite, never pass through what the client sent).

Hostnames are normalized before matching: lowercased, port, trailing dot and a leading `www.`
removed. Links, canonical URLs, OG images and sitemaps use the request host only if it is the
host of `NEXT_PUBLIC_SERVER_URL` or a Domain saved on an event. Any other host falls back to
`NEXT_PUBLIC_SERVER_URL`. Set `NEXT_PUBLIC_SERVER_URL` to the main site, e.g.
`https://sargamela.elabins.com` (no trailing slash).

Nothing in the app uses websockets (only `next dev` hot reload does), so no `Upgrade` /
`Connection` headers are needed.

### 1. DNS

At your DNS provider add records for the VPS IP:

| Type | Name | Value |
| --- | --- | --- |
| A | `sargamela` | VPS IPv4 |
| A | `*.sargamela` | VPS IPv4 |
| AAAA | `sargamela` and `*.sargamela` | VPS IPv6 (only if the VPS has one) |

(Adjust the names to your zone: with the zone `elabins.com`, `sargamela` is
`sargamela.elabins.com` and `*.sargamela` is `*.sargamela.elabins.com`.) The wildcard record
means a new event subdomain needs no DNS change.

### 2. Create the site in aaPanel

1. **Website** -> **Node project** -> **Add Node project** (this is the same project you
   already stop/start for deploys). Project path = the repo folder, run command
   `pnpm start`, port `3000`, with the production `.env` in place.
2. In the same dialog (or later in the project's **Domain name** tab) add both domains:
   `sargamela.elabins.com` and `*.sargamela.elabins.com`. aaPanel accepts a wildcard domain in
   this field. Tick **Map to external** / enable the proxy so aaPanel writes the nginx site
   file that proxies to `http://127.0.0.1:3000`.
3. If you use a plain **Reverse proxy** site instead (Website -> Add site -> then the site's
   **Reverse proxy** tab -> **Add reverse proxy**): target URL `http://127.0.0.1:3000`,
   sent domain `$host`. Either way, finish with step 4 below to fix the headers.

### 3. Wildcard certificate (DNS-01)

A wildcard certificate (`*.sargamela.elabins.com`) can only be issued with the **DNS-01**
challenge. HTTP-01 ("File verification" in aaPanel) cannot issue wildcards.

1. Site settings -> **SSL** -> **Let's Encrypt**.
2. Select **DNS verification** (not "File verification").
3. Choose the DNS provider (Cloudflare, Route53, DNSPod, ...). Under **DNS API** in aaPanel
   (Website -> **SSL** -> **DNS API** or the "Configure DNS API" link in that dialog) paste
   the provider's **API token**. Create the token with permission to edit DNS records for
   the zone only (for Cloudflare: "Zone / DNS / Edit" on `elabins.com`). If your DNS
   provider is not in the list, aaPanel offers manual TXT verification: it shows a
   `_acme-challenge` TXT record to add by hand, but then it cannot auto-renew.
4. Select both domains `sargamela.elabins.com` and `*.sargamela.elabins.com` (one
   certificate covers both), then **Apply**.
5. Turn on **Force HTTPS**. aaPanel renews the certificate by itself about 30 days before it
   expires; check the **SSL** tab now and then (Let's Encrypt certificates last 90 days).

### 4. nginx config

Site settings -> **Config file** (aaPanel shows the site's nginx `.conf`). aaPanel generates
most of this for you. What matters is that the three `proxy_set_header` lines below are
present inside `location /` (the generated reverse-proxy block often lacks the two
`X-Forwarded-*` ones), and that the redirect and certificate lines exist. A complete example:

```nginx
# HTTP -> HTTPS (aaPanel adds this when "Force HTTPS" is on)
server {
    listen 80;
    listen [::]:80;
    server_name sargamela.elabins.com *.sargamela.elabins.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name sargamela.elabins.com *.sargamela.elabins.com;

    # Written by aaPanel when you apply the certificate (paths differ per site)
    ssl_certificate     /www/server/panel/vhost/cert/sargamela.elabins.com/fullchain.pem;
    ssl_certificate_key /www/server/panel/vhost/cert/sargamela.elabins.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;

    client_max_body_size 50m;   # media uploads in the admin

    location / {
        proxy_pass http://127.0.0.1:3000;

        # The app depends on these three. Set them here; never pass through client values.
        proxy_set_header Host              $host;
        proxy_set_header X-Forwarded-Host  $host;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_http_version 1.1;
    }
}
```

`proxy_set_header` replaces any value the client sent, which is what you want:
`X-Forwarded-Host` decides which event is shown, and it must be the real hostname. Do not
use `proxy_set_header X-Forwarded-Host $http_x_forwarded_host;` (that passes the client's
value through).

Save, then **Reload** nginx from aaPanel (or `nginx -t && nginx -s reload`). Keep any
`include` lines aaPanel wrote (for example the Let's Encrypt `.well-known` rule); only add
the missing parts.

If the VPS has other sites on `*.elabins.com`, nginx picks the most specific `server_name`,
so `*.sargamela.elabins.com` does not clash with e.g. `blog.elabins.com`.

### 5. Add an event subdomain (every year)

1. Admin -> **Events** -> open the event.
2. In **Domains** add the hostname, e.g. `2026.sargamela.elabins.com`, and **Save**.
   (A hostname can belong to only one event. Saving a duplicate is rejected.)
3. Wait up to **60 seconds**. The list of events-with-domains is cached for at most 60 seconds
   and saving an event refreshes it right away, so it is usually instant, but allow the minute.
4. Open `https://2026.sargamela.elabins.com/`: it shows that event. DNS and the certificate
   already cover it (wildcard), so nothing to change on the server.

The main domain `sargamela.elabins.com` has no Domains entry. It shows the **active** event.
When you switch the active event (tick **Active** on another event; the others are
deactivated), the main domain moves to it, and the old event stays on its own subdomain.

### 6. Admin preview, per host

Logged-in admins can look at an event that is not live yet. Open
`https://<host>/next/preview-event?event=<event-slug>` (for example
`.../next/preview-event?event=sargamela-2027-28`) while logged in to the admin. The app sets
the `sargamela-event-preview` cookie and redirects to `/`. Use `?clear=1` to reset.

The cookie is **host-scoped**: it only applies on the host where you set it. A preview set on
`sargamela.elabins.com` does not carry to `2026.sargamela.elabins.com`; set it again on each
host you want to preview. The cookie is ignored for visitors who are not logged in.

### 7. Local check (before touching the server)

`*.localhost` names resolve to `127.0.0.1` in curl and Chrome, so no `/etc/hosts` edit is
needed. (If you prefer your own names, add `127.0.0.1 2026.sargamela.test` to `/etc/hosts` and
use that instead.)

1. Use a scratch database, never a real one. Run the app (`pnpm dev`, or `pnpm build &&
   pnpm start`) with `DATABASE_URL` pointing at it.
2. Create two events, each with an **Event Settings** document with a different fest name
   (e.g. "Alpha" and "Bravo"). Make the first one **Active**. On the second add the Domain
   `2026.sargamela.localhost` and save.
3. Check (adjust the port):

   ```bash
   curl -s http://localhost:3000/ | grep -o 'Alpha'                       # active event
   curl -s http://2026.sargamela.localhost:3000/ | grep -o 'Bravo'        # second event, by Host
   curl -s -H 'X-Forwarded-Host: 2026.sargamela.localhost' http://localhost:3000/ | grep -o 'Bravo'
   # unknown host: falls back to the active event; links use NEXT_PUBLIC_SERVER_URL
   curl -s -H 'X-Forwarded-Host: unknown.example.com' http://localhost:3000/ | grep -o 'Alpha'
   curl -s -H 'X-Forwarded-Host: 2026.sargamela.localhost' -H 'X-Forwarded-Proto: https' \
     http://localhost:3000/ | grep -o '[a-z0-9.:/-]*/og-image.webp' | sort -u
   # -> https://2026.sargamela.localhost/og-image.webp (the saved domain is used)
   ```

### 8. Check on the server

```bash
# which event does each host get?
curl -sI https://sargamela.elabins.com/ | head -1
curl -s  https://2026.sargamela.elabins.com/ | grep -o '<title>[^<]*'
# a spoofed header from outside must not change the event (nginx overwrites it)
curl -s -H 'X-Forwarded-Host: 2026.sargamela.elabins.com' https://sargamela.elabins.com/ | grep -o '<title>[^<]*'
#   -> same title as the first command (the active event), not the 2026 event
curl -sI http://2026.sargamela.elabins.com/ | grep -i '^location'   # -> https://2026.sargamela.elabins.com/
```

### Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| A subdomain shows the **wrong event** (usually the active one) | The hostname is not in that event's **Domains** (typo, or saved on another event), or less than a minute has passed. Check the exact spelling (no `https://`, no path). Then check nginx sends `Host` / `X-Forwarded-Host` as `$host` (`proxy_set_header` lines above). |
| Every subdomain shows the same event | nginx is not sending the hostname (the app sees `127.0.0.1:3000`). Add the `proxy_set_header Host $host; proxy_set_header X-Forwarded-Host $host;` lines and reload nginx. |
| **Links, canonical or OG URLs point at the main domain** while browsing a subdomain | The domain is not saved on any event, so the app treats it as unknown and falls back to `NEXT_PUBLIC_SERVER_URL`. Add it to the event's Domains. |
| Links use `http://` or the browser shows an **endless redirect loop** | `X-Forwarded-Proto` is missing or wrong. Set `proxy_set_header X-Forwarded-Proto $scheme;`. If another proxy/CDN sits in front of nginx and speaks HTTP to it, make sure the redirect rule does not bounce `https` visitors. |
| Browser warns about the certificate on subdomains | The certificate does not include `*.sargamela.elabins.com`, or it is the HTTP-01 one. Re-issue with DNS verification (step 3). A wildcard covers one level only: `a.b.sargamela.elabins.com` needs its own. |
| Certificate renewal fails | The DNS API token expired or lost the permission. Update it under **DNS API** in aaPanel and renew. |
| `2026.sargamela.elabins.com` does not resolve | The wildcard A record is missing, or DNS has not propagated yet (`dig +short 2026.sargamela.elabins.com`). |
| Preview cookie "does not work" on another subdomain | It is host-scoped. Open `/next/preview-event?event=<slug>` on that host too. |
| 502 Bad Gateway | The Node project is stopped or not on port 3000. Start it in aaPanel and check `curl -I http://127.0.0.1:3000/` on the VPS. |

## Later schema changes (developers)

1. Change the collections or globals, then run `pnpm payload migrate:create <name>` and commit the new file in `src/migrations/`.
2. Deploy as above (back up first). The server applies the new migrations when it starts.
