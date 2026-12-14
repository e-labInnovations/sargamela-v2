# CI/CD setup and everyday deploys

GitHub builds the site and the VPS only unpacks it. Nothing is built on the server any more.

Commands below are for the **aaPanel terminal on the VPS, as root**. The site folder is
`/www/wwwroot/sargamela.elabins.com`.

## 1. What happens when you push

1. You push to `main` (or start the workflow by hand: GitHub -> Actions -> `build` -> Run workflow).
2. The `checks` job runs: typecheck, lint and the integration tests (against a throwaway
   Postgres that exists only on GitHub).
3. If they pass, the `build` job builds the site on a Linux x64 machine. The build never touches
   a database. It produces `sargamela-<full commit sha>.tar.gz`.
4. The tarball is attached to the **`deploy-latest`** release. This is a rolling "pre-release",
   not a version release. The newest 5 builds are kept; older ones are deleted.

Where to look:

- Progress and failures: <https://github.com/e-labInnovations/sargamela-v2/actions/workflows/build.yml>
- The builds you can deploy: <https://github.com/e-labInnovations/sargamela-v2/releases/tag/deploy-latest>
  (or `./deploy.sh --list-builds` on the server).

Nothing is deployed by GitHub. **You deploy by running `./deploy.sh` on the VPS** (section 12).
The repo is public, so the server downloads the build with plain `curl`. No token, no SSH key
and no server access is stored in GitHub.

Sections 2 to 8 are one-time setup on the VPS: do them once, before the first deploy. None of
them stops the running site. They only work **after the CI/CD branch is merged to `main` and
the first `build` run on `main` has finished** (check the Actions tab, and that the
`deploy-latest` release has a `sargamela-<sha>.tar.gz` asset): section 7 downloads `deploy.sh`
from `main`, and section 10 downloads a build from `deploy-latest`. Sections 2 to 6 can be done
earlier.

## 2. Check the server

```bash
uname -m              # must print x86_64
node --version        # must be v24.22.3 or newer (24.24.0, from .nvmrc, is recommended)
pm2 --version
python3 --version
pg_dump --version
psql --version
```

- **`uname -m`** must be `x86_64`: the build is made for that. Anything else: stop and ask a
  developer.
- **`node`**: Payload supports Node `^22.23.5 || ^24.22.3 || >=26.13.1` (odd versions such as 25
  are not supported). pm2 starts the app with the Node pm2 itself runs on, unless
  `shared/node-bin` (section 3) names another one. That way only this app uses Node 24 and the
  other pm2 apps keep the server's default. With nvm, install 24 without changing the default:

  ```bash
  nvm install 24.24.0
  nvm alias default <the version that was default before>   # e.g. 25.2.1
  ~/.nvm/versions/node/v24.24.0/bin/node --version          # v24.24.0
  ```
- **`pg_dump`** is used for the backup before every deploy. Its major version must be the same
  as, or newer than, the database server's. Compare with the server's version:

  ```bash
  psql "<DATABASE_URL>" -Atc 'SELECT version();'
  ```

  (`<DATABASE_URL>` is the `DATABASE_URL=` value in the old `sargamela-v2/.env`.) If `pg_dump` is
  older than the server, the backup fails and the deploy stops (see section 12, `--no-backup`).

## 3. Create the folders

```bash
mkdir -p /www/wwwroot/sargamela.elabins.com/app/{releases,shared/{media,logs,backups}}
echo /root/.nvm/versions/node/v24.24.0/bin/node > /www/wwwroot/sargamela.elabins.com/app/shared/node-bin
```

`shared/node-bin` holds the absolute path of the `node` that runs the app (see section 2). Leave
it out only if pm2 itself already runs on a supported Node. Check after the first deploy with
`pm2 describe sargamela | grep -i "interpreter\|node.js version"`.

The layout is:

```
app/
  deploy.sh            the deploy script (section 7)
  current -> releases/<sha>   the live release (made by deploy.sh)
  releases/<sha>/      unpacked builds (newest 5 kept)
  shared/
    .env               settings and secrets, used by every release
    media/             uploaded images (MEDIA_DIR)
    logs/              pm2-out.log and pm2-error.log
    backups/           database dumps (newest 10 kept)
    node-bin           path of the node binary that runs the app (optional)
    previous           name of the release --rollback goes to
```

## 4. Copy the settings file

```bash
cd /www/wwwroot/sargamela.elabins.com
cp sargamela-v2/.env app/shared/.env
echo 'MEDIA_DIR=/www/wwwroot/sargamela.elabins.com/app/shared/media' >> app/shared/.env
chmod 600 app/shared/.env
```

`MEDIA_DIR` tells the site where uploaded images live, outside the releases, so they survive
every deploy. `DATABASE_URL` is read from this file, by the app and by the backup. It must be a
plain `postgresql://user:password@host:port/database` URL with no `?schema=...` on the end:
`pg_dump` rejects that parameter, so every deploy would stop at the backup.

If the file does not end with a newline, the `echo` may glue `MEDIA_DIR` onto the last line.
Check with `tail -n 3 app/shared/.env` (do not paste the output anywhere: it holds secrets) and
fix it with `nano` if needed.

`NEXT_PUBLIC_SERVER_URL` is **not** read from this file at runtime: it is fixed when GitHub builds
(section 8).

## 5. Copy the uploaded images

```bash
cd /www/wwwroot/sargamela.elabins.com
cp -a sargamela-v2/public/media/. app/shared/media/
find sargamela-v2/public/media -type f | wc -l
find app/shared/media -type f | wc -l
```

The two numbers must be equal. The old folder is left alone, so the current site keeps working.

This first copy is a head start. The final copy is repeated in section 10, right before the first
deploy and after admins stopped editing, so uploads made in the gap are not lost.

## 6. Save the old process details

```bash
pm2 ls
cd /www/wwwroot/sargamela.elabins.com
pm2 describe sargamela > app/shared/old-process.txt
```

`pm2 ls` shows the real name of the process that serves the site. It should be `sargamela`.
If it has another name, use that name in `pm2 describe` above, and see section 10 (the deploy
script only replaces an app called `sargamela`).

`old-process.txt` is your note of how the site runs today, for going back (section 11). The other
pm2 apps (`Node-RED elabins ...`, `dafit-canvas`, `hope`) are never touched by any of this.

nginx stays as it is: `location /` already proxies to `http://127.0.0.1:3000`, and the new
process listens there too.

## 7. Put `deploy.sh` on the server

```bash
curl -fsSL https://raw.githubusercontent.com/e-labInnovations/sargamela-v2/main/scripts/deploy.sh -o /www/wwwroot/sargamela.elabins.com/app/deploy.sh
chmod +x /www/wwwroot/sargamela.elabins.com/app/deploy.sh
```

Run the same two lines again whenever you want the newest version of the script. The script
only needs to be in `app/`; releases do not contain it.

**Make sure `DEPLOY_HOST` is not set on the server.** Run `echo "[$DEPLOY_HOST]"`: it must print
`[]` (or `[local]`). `DEPLOY_HOST` exists for deploying from a laptop over ssh. If it is exported
in a shell profile (`~/.bashrc`, `~/.profile`), `./deploy.sh` would try to `rsync` to that host
instead of deploying here. Remove that line, or run `unset DEPLOY_HOST`.

## 8. Optional: set the public URL for builds

Only needed if the public address is not `https://sargamela.elabins.com`. In GitHub:
Settings -> Secrets and variables -> Actions -> **Variables** -> New repository variable, name
`NEXT_PUBLIC_SERVER_URL`, value the full address (no trailing slash). It takes effect on the
next build. Without it, `https://sargamela.elabins.com` is used.

## 9. Order with the multi-event go-live

The multi-event go-live (`docs/deploy.md`, part 1) moves the site to a **new database**. Do it
in this order:

1. Do the go-live database steps in `docs/deploy.md` (steps 1 to 8: dump, legacy copy, new
   database, schema, import, verify). Those steps use the old checkout
   (`/www/wwwroot/sargamela.elabins.com/sargamela-v2`), which is fine.
2. Instead of "step 9", put the **new** `DATABASE_URL` in `app/shared/.env`
   (`nano app/shared/.env`).
3. Instead of "step 10" (build and start), run the first `./deploy.sh` (section 10).

If the go-live is already done and the old checkout already runs on the new database, just copy
its `.env` in section 4 and carry on.

Migrations that are not applied yet run when the new release starts. That is the step the
deploy waits for before it says the site is healthy.

## 10. First deploy

Do this at a quiet time, after the go-live database steps (section 9) and with admin edits
frozen. If you come straight from the go-live steps, the site is already stopped (step 5 of
`docs/deploy.md`) and stays down until this deploy answers. If the go-live was done earlier and
the old checkout is serving, the site stays up until the deploy itself, and is down only for the
few seconds between the old process being stopped and the new one answering. Before you run it:

1. **Final media sync** (safe to repeat):

   ```bash
   cd /www/wwwroot/sargamela.elabins.com
   cp -a sargamela-v2/public/media/. app/shared/media/
   find sargamela-v2/public/media -type f | wc -l
   find app/shared/media -type f | wc -l     # must be equal (or higher, never lower)
   ```

2. **If aaPanel manages the site** as a Node project (Website -> Node project), switch off its
   auto-start / daemon option now, so aaPanel does not start the old site again on port 3000.
   Do not stop or delete the project: the site is still running, and you want the project for
   going back. If `pm2 ls` showed a name other than `sargamela`, delete that one process
   yourself right before deploying (`pm2 delete <that name>`): the new app is always started
   under the name `sargamela` (from `ecosystem.config.cjs`). Never `pm2 delete all`.

   **The site is down from that `pm2 delete` on**, through the download, the backup and the
   unpack, and it stays down if any of those fail. So run `./deploy.sh` immediately after it.
   If the deploy fails before the new release answers, either fix the cause and rerun, or bring
   the old site back with section 11.

   If the old site is still running anywhere (the aaPanel project, a pm2 app under another name
   or another user's pm2), the deploy notices that port 3000 is still taken after it stopped
   `sargamela`, starts nothing, prints `something else is still serving :3000` and exits with an
   error. Stop that process and rerun.

3. **Check the new database was never changed by `payload dev`.** A database that was (a "dev
   push") makes Payload ask an interactive question on start, which under pm2 just kills the
   app. This must print nothing:

   ```bash
   psql "<DATABASE_URL>" -Atc 'SELECT 1 FROM payload_migrations WHERE batch = -1'
   ```

   If it prints `1`, stop and get a developer: do not deploy onto that database.

Then:

```bash
cd /www/wwwroot/sargamela.elabins.com/app
./deploy.sh
```

It will:

1. find the newest build on `deploy-latest` and download it;
2. dump the database to `shared/backups/` (stops here, changing nothing, if the dump fails);
3. unpack it into `releases/<sha>` and point `current` at it;
4. delete the pm2 app `sargamela` (the old one) and start the new one from `current`;
5. wait up to two minutes for `/api/health` to answer (this is where migrations run);
6. keep the newest 5 releases and delete older ones.

Then check:

```bash
pm2 ls                      # sargamela is "online"; the other apps are unchanged
./deploy.sh --list          # current -> .../releases/<sha>
curl -s http://127.0.0.1:3000/api/health     # {"ok":true}
```

And in a browser: the home page loads, you can log in to `/admin`, and an uploaded image
opens. `pm2 describe sargamela` shows `exec cwd` ending in `releases/<sha>`: that is the build
that is live.

If the health check fails on this very first deploy there is no previous release to go back
to: the script says so and exits with an error, and leaves the new files in place. Read the logs
(`pm2 logs sargamela --lines 60 --nostream`), then either fix and rerun, or go back to the old
checkout (section 11).

## 11. Going back to the old checkout

For the unlikely case that you want the old setup back:

```bash
pm2 delete sargamela
cd /www/wwwroot/sargamela.elabins.com/sargamela-v2 && pm2 start npm --name sargamela -- start
pm2 save
```

That is the usual form. **Compare it with `app/shared/old-process.txt`** (the saved
`pm2 describe sargamela`: script, exec cwd, interpreter, args) and adapt it if the old process was
started differently, for example from the aaPanel Node project. Only the app called `sargamela` is
deleted; never run `pm2 delete all`.

The old checkout has its own `.env` and `public/media`. Images uploaded since the first deploy
are in `app/shared/media`, not there; copy them back with
`cp -a app/shared/media/. sargamela-v2/public/media/`.

## 12. Everyday use

Always from `/www/wwwroot/sargamela.elabins.com/app`:

| Command | What it does |
| --- | --- |
| `./deploy.sh` | Deploys the newest build on `deploy-latest`. |
| `./deploy.sh <sha>` | Deploys the build of one commit. A short sha (7+ characters) works. |
| `./deploy.sh --rollback` | Goes back to the previous release. **Code only: database migrations are not undone** (see below). No backup is taken. Running it twice switches back to the newer one. |
| `./deploy.sh --list` | Shows `current`, `previous` and the releases on the server. |
| `./deploy.sh --list-builds` | Shows the builds that can be downloaded. |
| `./deploy.sh --no-backup` | Skips the database dump. Can be combined with a sha. |
| `./deploy.sh --file <path>` | Deploys a tarball (or a `.zip` of one) you already downloaded. |

After a push to `main`, wait for the green check in the Actions tab, then run `./deploy.sh`.

### What a deploy does when something is wrong

- **The backup fails** (`pg_dump` missing or older than the database, bad `DATABASE_URL`): nothing
  has changed, the script exits with an error. Fix the cause, or rerun with `--no-backup` if you
  accept deploying without a fresh dump.
- **Something else still holds port 3000** after the old `sargamela` was stopped (the aaPanel
  project, a pm2 app under another name): the script starts nothing, puts the previous release
  back, prints `something else is still serving :3000` and exits with an error. Stop that
  process and rerun.
- **The new release does not answer** within about two minutes, or pm2 shows it restarting
  (crash loop): the script switches back to the previous release by itself, prints the last log
  lines of the new release and exits with an error.
- **A migration fails**: Payload stops the new release as soon as a migration throws, so it never
  answers. The script prints `MIGRATION FAILED` in large letters with the error, switches back to
  the previous release (the site stays up on the old code) and exits with an error. Migrations
  that ran *before* the failing one in the same deploy stay applied: switching code back does not
  undo them. The message names the backup taken just before the deploy; if the old code does not
  work with the half-migrated database, restore that backup (see "Backups" below and "Roll back a
  later deploy" in `docs/deploy.md`). Get a developer to fix the migration, then deploy again.
- **Redeploying the release that is already live** (`./deploy.sh <live sha>`): it is restarted
  as it is, not unpacked again, and `previous` keeps pointing at the release before it.

### Rolling back

`./deploy.sh --rollback` only swaps the code back to the previous release and restarts it. It
does **not** undo database migrations. If the release you are leaving added a migration, the
old code runs on the new schema; that is usually fine for additive changes and wrong for
destructive ones. If in doubt, restore the backup as well (below).

### Backups

Each deploy first writes `shared/backups/<UTC date>-<time>-<short sha>.sql.gz`. The newest 10
are kept. List them:

```bash
ls -lh /www/wwwroot/sargamela.elabins.com/app/shared/backups
```

To restore one into an empty or scratch database (or over the live one, see the warning):

```bash
pm2 stop sargamela
gunzip -c /www/wwwroot/sargamela.elabins.com/app/shared/backups/<file>.sql.gz | psql "<DATABASE_URL>"
pm2 start sargamela
```

**Restoring overwrites.** The dump is plain SQL: loading it into a database that already has
tables fails or mixes old and new data. Restore into a new empty database and point
`shared/.env` at it, or empty the schema first (the `DROP SCHEMA public CASCADE` command in "Roll back a later
deploy" in `docs/deploy.md`). Stop the app first (`pm2 stop sargamela`), as above, so nothing writes while
you restore. After restoring older data, deploy or roll back to the code that matches it.

### Logs

```bash
tail -n 100 /www/wwwroot/sargamela.elabins.com/app/shared/logs/pm2-out.log
tail -n 100 /www/wwwroot/sargamela.elabins.com/app/shared/logs/pm2-error.log
pm2 logs sargamela --lines 60 --nostream
```

Logs live in `shared/logs`, so they survive deploys.

### Settings you can override

These are environment variables for one run, for example `DEPLOY_KEEP=8 ./deploy.sh`. The defaults
are what this guide assumes:

| Variable | Default |
| --- | --- |
| `DEPLOY_ROOT` | `/www/wwwroot/sargamela.elabins.com/app` |
| `DEPLOY_PORT` | `3000` (only used for the health check; the app itself listens on the port in `ecosystem.config.cjs`) |
| `DEPLOY_HEALTH_PATH` | `/api/health` |
| `DEPLOY_KEEP` | `5` (releases kept) |
| `DEPLOY_REPO` | `e-labInnovations/sargamela-v2` |
| `DEPLOY_RELEASE_TAG` | `deploy-latest` |
| `DEPLOY_HOST` | unset = deploy on this machine. Leave it unset on the VPS. |

There is also a `DEPLOY_APP` (pm2 app name), but leave it alone: `ecosystem.config.cjs` always
starts the app as `sargamela`, so any other value makes the script look for an app that is never
started.
