# Deploying

This file has four parts:

1. **Go-live of the multi-event version** (one time): moves the site from the old database to a
   new one. Read it fully before the day.
2. **Later deploys**: a short pointer. Releases are built by GitHub and deployed with
   `./deploy.sh`; the one-time server setup is in [ci-cd-setup.md](ci-cd-setup.md).
3. **Subdomains, proxy and TLS**: nginx, DNS and certificates for event subdomains.
4. **Later schema changes**: for developers.

Commands are for the aaPanel terminal on the VPS, run in the old checkout
(`/www/wwwroot/sargamela.elabins.com/sargamela-v2`, the folder with `package.json`). The go-live
database steps need the source code and `pnpm`, so they run there. If the CI/CD deploys from
[ci-cd-setup.md](ci-cd-setup.md) are already set up, the site itself runs from `app/` instead:
steps 5, 9, 10 and "Roll back" below say what changes. `<db_user>`, `<db_password>` and the database names are placeholders: use your
own.

General rules:

- **Never run `pnpm dev` / `next dev` against a real database.** Dev mode changes the schema
  directly (that is how the old production schema was made: its `payload_migrations` table
  holds a single `dev` row).
- Commands that load Payload get `NODE_ENV=production`, so Payload never changes a schema
  by itself.
- In the old checkout, `pnpm build` reads the database (pages are rendered at build time), so
  `.env` must point at the right database **before** you build. (Builds made by GitHub never
  touch a database.)
- Use `npx pnpm@10 ...` for every pnpm command (pnpm 11 is refused by `package.json`).

## Go-live of the multi-event version (one time)

### What happens

The new version stores everything per **event** (one event = one Sargamela). Its database
layout is different from the old one (new ids, an `events` table, per-event settings), so it
cannot run on the old database.

The old database is **never changed**. Instead:

1. You take a fresh dump of the old database and restore it as a separate copy, the
   **legacy database** (the import reads from this copy).
2. You create an **empty new database** and build the new layout in it with
   `payload migrate` (one migration, `initial`).
3. The **import script** copies everything from the legacy database into the new one.
4. The **verify script** compares both. Only if it says `OK` do you switch the site to the
   new database.

**Roll back** = point the site back at the old database (untouched) and redeploy the previous
build. No restore is needed.

Names used below:

| Name | What it is |
| --- | --- |
| `OLD_DB` | the database the live site uses today (the `DATABASE_URL` in `.env`). Never changed. |
| `LEGACY_DB` | e.g. `sargamela_legacy`: a restored copy of today's dump. The import reads it. |
| `NEW_DB` | e.g. `sargamela_new`: the new, empty database the site switches to. |

### What the import copies

- One event is created: **Sargamela 2026-27** (slug `sargamela-2026-27`), active, not
  locked, no domains. All participants, competition categories, competition items (with
  results and grades) and pages belong to it.
- The old **Settings** and **SEO** globals (grade system, points, social links, ticker news,
  program files, robots) become this event's **Event Settings** and **Event SEO**.
- **Users** keep their email and password: everyone logs in with the same password as
  before. (On the first login Payload re-saves the password in its newer format; nothing to do.)
  Every imported user becomes a **super admin** (both prod users today).
- **Media** rows keep their file names, so the files in `public/media/` keep working. The media
  folder is not moved or copied: leave it where it is. (`public/media/` is not in git, so
  `git checkout` does not touch it. If you ever deploy into a different folder, copy
  `public/media/` there.)
- Forms, form submissions, redirects and media folders are copied too (none exist today).
- Every row gets a new id; every link between rows (results, grades, categories, uploads,
  links inside rich text) is rewritten to the new ids.

Not copied (on purpose):

| Old table | Why |
| --- | --- |
| `payload_preferences*` | admin screen settings (column widths, sorting); they reset to defaults |
| `payload_locked_documents*` | "someone is editing this" locks; stale |
| `users_sessions` | logins; everyone logs in again (same password) |
| `payload_migrations` | the new database records its own `initial` migration |
| `payload_jobs*` | job queue; nothing is queued in this app |
| `payload_kv` | Payload's internal cache |
| `exports*` | old CSV export downloads; export again if needed |

The import runs in **one transaction**: it either copies everything or nothing. It refuses to
run if the new database already has any data, and it stops (writing nothing) if the old
database contains a table it does not know.

### Changes admins will notice

- One extra admin item, **Events**, and an event picker at the top of the admin: participants,
  categories, items, pages, Event Settings and Event SEO belong to the selected event.
- The **JSON importer** plugin is removed. It wrote raw database rows without running Payload's
  checks (no login check, no event, no lock check). Use the CSV **Import** instead.
- **CSV import** now runs straight away in the upload request (no background job) and writes
  into the event selected in the admin.
- **CSV export is not limited to the selected event**: an export contains rows of every event
  the user can see. Filter on the event column if you need one event.
- **Roles.** Users have a role: **super admin** (everything: users, events, shared
  collections) or **event admin** (only the events assigned to them). After the import both
  existing users are super admins. To add an event admin, a super admin opens **Users** ->
  **Create New**, sets **Role** to **Event admin**, adds one or more events with
  **Assign Event**, and saves. Only super admins can change a user's role or events.

### Before the day: rehearse

A developer rehearsed the whole go-live on 2026-12-14 with the prod dump of 2026-12-13
(results in "Expected output" below). Rehearse again if the code changed since: run steps 3
to 10 on a local machine with scratch databases, using a fresh dump.

### Step 0: prepare (any time before)

1. Node **24.22.3 or newer** on the VPS (the repo's `.nvmrc` says 24.24.0):

   ```bash
   nvm install        # reads .nvmrc
   nvm use
   node -v            # v24.22.3 or newer
   ```

   In aaPanel select the same Node version for the Node project (Website -> Node project ->
   the project's settings -> Node version).

2. Note what you will need for a rollback:

   ```bash
   git rev-parse HEAD > ~/sargamela-previous-commit   # the commit that runs today
   cp .env ~/sargamela-env-before-golive              # today's .env (points at OLD_DB)
   ```

3. Agree on a **freeze window** with the admins: no edits (results, settings, participants) from
   step 1 until the site is checked after step 10. Edits made in the old admin after the dump
   are not copied. Visitors can keep using the site until step 5.

### Step 1: freeze

Tell admins to stop editing and to log out of the admin.

### Step 2: fresh dump of the old database (also your backup)

```bash
export PGHOST=127.0.0.1 PGUSER=<db_user> PGPASSWORD='<db_password>'
OLD_DB=<old database name>
DUMP=~/sargamela-$(date +%F).dump    # set once; every later step uses $DUMP
pg_dump -Fc -d "$OLD_DB" -f "$DUMP"
```

Check that the dump is real. The file must not be empty, and the listing must show table data
(about 60 tables, including `participants`, `settings` and `users`):

```bash
ls -lh "$DUMP"
pg_restore -l "$DUMP" | grep -c "TABLE DATA"
pg_restore -l "$DUMP" | grep "TABLE DATA public \(participants\|settings\|users\) "
```

### Step 3: restore the dump as the legacy database

Create an empty database `sargamela_legacy` (aaPanel -> **Databases** -> **PostgreSQL** ->
**Add database**, owner `<db_user>`; or `createdb sargamela_legacy` if your user may create
databases). Then:

```bash
LEGACY_DB=sargamela_legacy
pg_restore --no-owner --no-acl --no-comments -d "$LEGACY_DB" "$DUMP"
echo $?    # must be 0
psql -d "$LEGACY_DB" -Atc "SELECT count(*) FROM participants"   # same number as on the site
```

### Step 4: create the empty new database

Create `sargamela_new` the same way (empty, owner `<db_user>`). Do not restore anything into it.

```bash
NEW_DB=sargamela_new
```

Write the two connection URLs once (if the password contains characters like `@ : / ? #`,
write them URL-encoded, e.g. `@` as `%40`):

```bash
LEGACY_URL="postgresql://<db_user>:<db_password>@127.0.0.1:5432/$LEGACY_DB"
NEW_URL="postgresql://<db_user>:<db_password>@127.0.0.1:5432/$NEW_DB"
```

### Step 5: stop the site and get the new code

1. Stop the site: aaPanel -> Website -> Node project -> **Stop** (old checkout). If the site
   already runs from `app/` (CI/CD setup), run `pm2 stop sargamela` instead.
2. Get the new code and install it in the **old checkout** (this is for the go-live commands
   in steps 6 to 8; the site itself comes from CI with `./deploy.sh`):

   ```bash
   git fetch origin
   git checkout main          # or the release tag / commit you deploy
   git pull
   npx pnpm@10 install --frozen-lockfile
   ```

### Step 6: build the schema in the new database

First make sure both URLs are set in this shell (steps 3 and 4); the commands below stop with
an error if one is missing:

```bash
: "${NEW_URL:?}" "${LEGACY_URL:?}"
```

```bash
DATABASE_URL="$NEW_URL" NODE_ENV=production npx pnpm@10 payload migrate
```

The output must show `Migrating: 20261214_030502_initial` and `Migrated:  20261214_030502_initial`.
Check: `psql -d "$NEW_DB" -Atc "SELECT name FROM payload_migrations"` prints exactly one line,
`20261214_030502_initial`.

If `payload migrate` asks about dev mode or a `dev` migration, answer **No**: you are on the
wrong database. Stop and check `NEW_URL`.

### Step 7: import

```bash
LEGACY_DATABASE_URL="$LEGACY_URL" DATABASE_URL="$NEW_URL" NODE_ENV=production \
  npx pnpm@10 payload run scripts/import-legacy.ts
```

It prints which database it reads and which it writes, then one line per table with the
legacy and the imported row count, then the skipped tables. The last line must be
`import: done. Next: run scripts/verify-import.ts`. If it prints `import: FAILED, nothing was
written.`, nothing was written: do not go on; read the message, fix the cause, and either
rerun (the new database is still empty) or go back to the old site with "Roll back" steps 3
and 4.

### Step 8: verify (the gate)

```bash
LEGACY_DATABASE_URL="$LEGACY_URL" DATABASE_URL="$NEW_URL" NODE_ENV=production \
  npx pnpm@10 payload run scripts/verify-import.ts
echo $?    # must be 0
```

It checks: the event, that every user is a super admin (and the user count equals the old
one), row counts per table, every copied row equals its old row (with new
ids), every link points at an existing row, the event settings (points and grades) equal the
old settings, and the scoreboard and the per-category scoreboard equal what the old site
calculates from the old database. It prints the scores (old -> new) and ends with
`verify: OK (<n> checks)`.

**If verify fails (`FAIL ...` lines, exit code 1), do not switch.** Go back to the old site
with "Roll back" steps 3 and 4 (`.env` still points at `OLD_DB`, so skip step 2).

Run verify before anyone logs in to the new database: a login re-saves that user's password
in the new format, and verify would then report the `users` row as different.

### Step 9: switch the site to the new database

Edit `.env` (aaPanel file manager, or `nano .env`) and change only `DATABASE_URL` to the
new database. With the CI/CD setup the file to edit is `app/shared/.env`, not the checkout's
`.env`:

```
DATABASE_URL=postgresql://<db_user>:<db_password>@127.0.0.1:5432/sargamela_new
```

### Step 10: build and start

**With the CI/CD setup** ([ci-cd-setup.md](ci-cd-setup.md), section 9): skip the rest of this
step. Run the first `./deploy.sh` from `app/` instead. It backs up the new database, installs
the newest CI build and starts it. `NEXT_PUBLIC_SERVER_URL` comes from the GitHub build
(default `https://sargamela.elabins.com`), so there is nothing to check here.

Before that first `./deploy.sh`, check that the database was never changed by `payload dev` (a
"dev push"). Such a database makes Payload ask an interactive question on start, which under pm2
kills the app. This must print nothing (if it prints `1`, stop and get a developer):

```bash
psql -d "$NEW_DB" -Atc 'SELECT 1 FROM payload_migrations WHERE batch = -1'
```

**Old checkout only** (no CI/CD setup yet): `NEXT_PUBLIC_SERVER_URL` is baked into the build, so
check it first. It must print the public URL:

```bash
grep NEXT_PUBLIC_SERVER_URL .env    # must print https://sargamela.elabins.com
```

```bash
npx pnpm@10 build
```

It must end without errors (the build reads the new database). Then aaPanel -> Node project
-> **Start**.

### Step 11: check

```bash
for p in / /live /admin/login /api/fest/scoreboard; do
  curl -s -o /dev/null -w "%{http_code} $p\n" "https://sargamela.elabins.com$p"
done
curl -s https://sargamela.elabins.com/api/fest/scoreboard | grep -o '"name":"[^"]*"\|"score":[0-9]*'
```

Check that the canonical/OG URL is the public one, not `localhost`:

```bash
curl -s https://sargamela.elabins.com/ | grep -o 'og:url" content="[^"]*'
```

It must print `og:url" content="https://sargamela.elabins.com`.

The four requests above must say `200`, and the scores must be the ones verify printed. Then log in to the
admin with your usual email and password, open **Events** (one event, active) and **Event
Settings** (same fest name, points and grades as before), and open the home page and the live
screen in a browser. Then end the freeze.

Keep `OLD_DB`, `LEGACY_DB` and the dump for a few weeks. After that, `LEGACY_DB` can be dropped;
keep the dump file and `OLD_DB` until you are sure you will not roll back.

### Roll back

`OLD_DB` was never changed, so rolling back is: run the old code on it again.

1. aaPanel -> Node project -> **Stop**.
2. Put the old `.env` back (it points at `OLD_DB`):

   ```bash
   cp ~/sargamela-env-before-golive .env
   ```

3. Redeploy the previous build (**old checkout only**; if the site runs from `app/`, set
   `DATABASE_URL` in `app/shared/.env` back to the old database and run
   `./deploy.sh <previous sha>` instead, or see "Going back to the old checkout" in
   [ci-cd-setup.md](ci-cd-setup.md)):

   ```bash
   git checkout "$(cat ~/sargamela-previous-commit)"
   npx pnpm@10 install --frozen-lockfile
   npx pnpm@10 build
   ```

   (The old code also runs on Node 24. If you changed the Node version in aaPanel and the old
   build has trouble, set the version back.)
4. aaPanel -> Node project -> **Start**, then check `/` and `/api/fest/scoreboard`.

Edits that admins made on the new site after step 10 are not in `OLD_DB`; they are lost by a
rollback. `NEW_DB` still has them if you need to look something up.

### Expected output (rehearsal of 2026-12-14, prod dump of 2026-12-13)

Import (tables with rows):

```
created event "Sargamela 2026-27" (sargamela-2026-27) id <uuid>
media                                                         13        13
competition_categories                                         5         5
participants                                                   6         6
competition_items                                             68        68
competition_items_grade                                        3         3
seo -> event_seo                                               1         1
seo_robots -> event_seo_robots                                 2         2
settings -> event_settings                                     1         1
settings_grade_system -> event_settings_grade_system           3         3
settings_social_links -> event_settings_social_links           2         2
users                                                          2         2
```

Verify (end):

```
scoreboard (legacy -> new):
  Anangadi                    13 ->    13
  Thiruthiyad                  6 ->     6
  Ponnempadam                 20 ->    20
  Karad                       11 ->    11
  Vazhayoor                   10 ->    10
  chunkam                      0 ->     0
verify: OK (260 checks)
```

Your numbers will differ if data changed since.

## Later deploys

Releases are built by GitHub when you push to `main` (checks, then a build attached to the
`deploy-latest` release). To deploy, run on the VPS:

```bash
cd /www/wwwroot/sargamela.elabins.com/app
./deploy.sh
```

The script takes a database backup first, installs the build, restarts the site and rolls back
by itself if the site does not answer. A failed migration is one such case: Payload stops the new
release, the script prints `MIGRATION FAILED` with the error and the path of the backup it just
took, and switches back to the previous release. Migrations of that deploy that ran before the
failing one are **not** undone by that; if the old code cannot work with them, restore the backup
(below). One-time setup, every option (`<sha>`, `--rollback`,
`--list`, `--no-backup`, ...) and how to restore a backup are in
[ci-cd-setup.md](ci-cd-setup.md). Migrations run when the new release starts (`prodMigrations`
in `src/payload.config.ts`); you do not run `payload migrate` by hand.

### Roll back a later deploy

`./deploy.sh --rollback` only swaps the code back; it does not undo migrations. If a release
added a migration and you need the old schema back, do this:

1. **Stop the site** (`pm2 stop sargamela`).
2. Empty the schema, then restore the backup into it. Do **not** use `pg_restore --clean`: it
   only drops what is in the dump, so tables a migration added survive and break the restore.
   Run as the owner of the database (if the schema ends up owned by another role, also run
   `GRANT ALL ON SCHEMA public TO <db_user>;`):

   ```bash
   psql -d <db_name> -v ON_ERROR_STOP=1 -c 'BEGIN; DROP SCHEMA public CASCADE; CREATE SCHEMA public; COMMIT;'
   pg_restore --no-owner --no-acl -d <db_name> ~/sargamela-<date>.dump
   echo $?   # must be 0
   ```

   The backups `./deploy.sh` takes are plain SQL (`.sql.gz`), not `pg_restore` dumps. Restore
   one into the emptied schema with `gunzip -c <file>.sql.gz | psql "<DATABASE_URL>"` instead
   of the `pg_restore` line.
3. Redeploy the previous build: `./deploy.sh <previous sha>` (`./deploy.sh --list-builds` shows
   what is available), then `pm2 ls`. Restoring only the database is not enough: the new build
   would run its migrations again on start.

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
    http2 on;              # nginx 1.25.1 or newer (check with `nginx -v`). On older nginx
                           # delete this line and write `listen 443 ssl http2;` and
                           # `listen [::]:443 ssl http2;` above instead.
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

Save, then **test the config before reloading**: run `nginx -t` in the terminal. It must
print `syntax is ok` and `test is successful`; if not, fix the file first (a reload with a
broken file can take every site on the VPS down). Then **Reload** nginx from aaPanel (or
`nginx -s reload`). Keep any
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
| Links use `http://` | The app builds `http://` links only when `X-Forwarded-Proto` says `http` (a missing header means `https`). That happens when something in front of nginx (a CDN such as Cloudflare in "Flexible" mode) talks plain HTTP to nginx, so `$scheme` is `http`. Make the CDN connect over HTTPS ("Full (strict)"), or set `proxy_set_header X-Forwarded-Proto https;` if every visitor reaches the site over HTTPS. |
| The browser shows an **endless redirect loop** | Same cause: a CDN/proxy in front of nginx speaks HTTP to it, and "Force HTTPS" keeps redirecting. Switch the CDN to HTTPS to the origin ("Full (strict)"). |
| Browser warns about the certificate on subdomains | The certificate does not include `*.sargamela.elabins.com`, or it is the HTTP-01 one. Re-issue with DNS verification (step 3). A wildcard covers one level only: `a.b.sargamela.elabins.com` needs its own. |
| Certificate renewal fails | The DNS API token expired or lost the permission. Update it under **DNS API** in aaPanel and renew. |
| `2026.sargamela.elabins.com` does not resolve | The wildcard A record is missing, or DNS has not propagated yet (`dig +short 2026.sargamela.elabins.com`). |
| Preview cookie "does not work" on another subdomain | It is host-scoped. Open `/next/preview-event?event=<slug>` on that host too. |
| 502 Bad Gateway | The site is stopped or not on port 3000. Check `pm2 ls` (CI/CD setup) or start the Node project in aaPanel (old checkout), then check `curl -I http://127.0.0.1:3000/` on the VPS. |

## Later schema changes (developers)

1. Change the collections, run `npx pnpm@10 generate:types`, then
   `npx pnpm@10 payload migrate:create <name>` (it compares the config with the last snapshot
   in `src/migrations/`). Commit the new files in `src/migrations/` and the updated
   `src/migrations/index.ts`.
2. Push to `main`, wait for the build, then deploy as in "Later deploys" (`./deploy.sh` backs up
   first).

The go-live schema is the single migration `20261214_030502_initial`. Integration tests do not
use migrations: they push the current schema into the `sargamela_test` database.
