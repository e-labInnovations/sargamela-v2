# CI build + manual VPS deploy (pika-style) — design

Status: approved 2026-12-14

## Intent

Today a release means: stop the aaPanel Node project, `git pull`, `pnpm install`, `payload
migrate`, `pnpm build` on the VPS, start. The build runs on the server, needs the production
database at build time, is slow, and has no quick way back.

The owner wants the same setup as their other project, `pika-v2`: every push to `main` builds the
app on GitHub; when they are ready, they run one script on the VPS and the site is up to date.
Deploying stays a manual step they trigger on the VPS.

## Goals

- Push to `main` (and a manual "Run workflow") builds a Linux x64 production bundle on GitHub
  Actions and publishes it as a downloadable file.
- One script on the VPS, `scripts/deploy.sh`, downloads a build, installs it next to the previous
  ones, switches the site to it, checks it answers, and switches back by itself if it does not.
- One-command rollback to the previous build.
- Pending migrations run when the new build starts, and a failed migration fails the script.
- README and `docs/deploy.md` describe the new way to deploy; the old "build on the server"
  routine is replaced.

## Non-goals

- Automatic deploy from GitHub to the VPS (no SSH key or VPS access stored in GitHub).
- Docker, preview environments, staging.
- Changing the multi-event go-live itself (`docs/deploy.md` part 1): it still runs once, before or
  together with the first deploy of this setup.

## Anti-goals

- A build that connects to, or writes to, any database.
- A deploy that overwrites uploads, `.env` or logs.
- Any GitHub credential on the VPS.
- Breaking local development (`pnpm dev`, tests) or the existing go-live scripts.

## Constraints

- Repo `e-labInnovations/sargamela-v2` is **public**: builds are attached to a GitHub release and
  downloaded with plain `curl`, no token (same as pika).
- VPS is linux/x64 with aaPanel; pika already runs there under pm2 with this exact scheme.
- Today (owner, 2026-12-14): the site runs from the git checkout
  `/www/wwwroot/sargamela.elabins.com/sargamela-v2`, already under pm2 as a fork-mode app named
  `sargamela` (pm2 id 1, next to `Node-RED elabins …`, `dafit-canvas`, `hope`), with its `.env` and
  uploads in `public/media` there. nginx proxies `location /` to `http://127.0.0.1:3000`
  (WebSocket upgrade headers, `Host`, `X-Forwarded-*` set). The new layout goes in a sibling
  folder, `/www/wwwroot/sargamela.elabins.com/app`; the old checkout stays as a fallback.
- `sharp` is imported at module scope in `src/payload.config.ts`, so the bundle must carry the
  linux x64 build of sharp; the build has to run on Linux.
- Node `>=24.22.3` (`package.json` engines); pnpm 10 (`^9 || ^10`, pnpm 11 refused).
- Prod runs Payload with `prodMigrations` already, and skips them during `next build`
  (`NEXT_PHASE === 'phase-production-build'`).
- The go-live has to happen outside the fest window (as in the existing spec).

## Approaches

- **A. pika's setup (chosen).** GitHub builds a Next.js standalone bundle and publishes it on a
  rolling `deploy-latest` prerelease; `deploy.sh` on the VPS installs it into
  `releases/<sha>`, flips a `current` symlink, restarts pm2, health-checks, auto-rolls back.
  Proven on the same VPS; no build on the server; instant rollback. Costs a one-time move from
  the aaPanel Node project to pm2 and a new folder layout.
- B. Docker image on GHCR, VPS pulls and restarts. Adds Docker to prod, volumes for uploads,
  and a second deploy style next to pika. Not chosen.
- C. CI only checks; `deploy.sh` still does `git pull` + build on the VPS. Smallest change but
  keeps the slow on-server build that needs the database and has no instant rollback. Not chosen.

## Design (decided)

### Build on GitHub — `.github/workflows/build.yml`

- Triggers: push to `main`, `workflow_dispatch`. `concurrency` per ref, no cancel.
- `runs-on: ubuntu-latest`, Node 24, pnpm via `pnpm/action-setup` reading `packageManager`
  (add `"packageManager": "pnpm@10.x.y"` to `package.json`, matching the lockfile's pnpm 10).
- `pnpm install --frozen-lockfile`, then `pnpm build` with placeholder `DATABASE_URL` /
  `PAYLOAD_SECRET`, `PAYLOAD_DISABLE_PROD_MIGRATIONS=true`, and
  `NEXT_PUBLIC_SERVER_URL` from repo variable `vars.NEXT_PUBLIC_SERVER_URL` defaulting to
  `https://sargamela.elabins.com` (it is inlined into the client bundle at build time).
- Assemble `dist/`: `.next/standalone/.`, `.next/static`, `public/` (without `public/media`),
  `ecosystem.config.cjs`. Fail the job if the linux x64 sharp binary is missing, or if `.env*`,
  `media`, `public/media` ended up in the bundle.
- `tar -czf sargamela-<sha>.tar.gz`, upload to the rolling prerelease `deploy-latest`
  (created if missing, not marked latest), update its notes with the commit, keep the newest
  5 assets.
- `permissions: contents: write` only.

### App changes so the build needs no database

- `next.config.js`: `output: 'standalone'`, `outputFileTracingRoot`, and
  `outputFileTracingExcludes` for runtime state (`public/media/**`, tests, reports).
- `src/payload.config.ts`: build-phase guard also honours `PAYLOAD_DISABLE_PROD_MIGRATIONS`.
- `src/app/(frontend)/[slug]/page.tsx`: no `generateStaticParams` DB query at build; pages render
  on request (`dynamic = 'force-dynamic'`). Pages are per event and resolved by host anyway.
- Any other route that queries Payload at build time is made dynamic the same way. Proof: the
  build passes with the placeholder `DATABASE_URL` pointing at nothing.

### Uploads live outside the release

- Media `staticDir` comes from `MEDIA_DIR` when set, else the current `public/media` path, so local
  development and tests are unchanged.
- On the VPS, `shared/.env` sets `MEDIA_DIR=<root>/shared/media`. Existing files move there once.

### pm2 — `ecosystem.config.cjs`

- App name `sargamela`, `script: 'server.js'`, `cwd: __dirname`, fork mode, one instance,
  `HOSTNAME=127.0.0.1`, `PORT=3000` (what nginx proxies to today; nginx config unchanged), logs in
  `../../shared/logs/`. Same restart rule as pika: `pm2 delete` + `pm2 start` from `current`.

### VPS script — `scripts/deploy.sh`

Port of pika's `deploy.sh`, with these names and defaults (all overridable by env):
`DEPLOY_ROOT=/www/wwwroot/sargamela.elabins.com/app`, `DEPLOY_APP=sargamela`,
`DEPLOY_PORT=3000`, `DEPLOY_REPO=e-labInnovations/sargamela-v2`, `DEPLOY_RELEASE_TAG=deploy-latest`,
`DEPLOY_KEEP=5`, `DEPLOY_HEALTH_PATH` = a route that initialises Payload (e.g. `/api/fest/events`
or `/api/users/me`; builder picks one that returns 2xx without login and touches the database).

Commands: `./deploy.sh`, `./deploy.sh <sha>`, `./deploy.sh --file <path>`, `--rollback`,
`--list`, `--list-builds`. Layout: `<root>/releases/<sha>`, `<root>/current` symlink,
`<root>/shared/{.env,media,logs,previous,backups}`.

Flow: download (or take `--file`) → verify tarball → **database backup** → unpack into
`releases/<sha>` (the live release is never unpacked over) → symlink `shared/.env` into the
release → flip `current` → pm2 delete, wait for the port to come free (abort and restore if
something else still serves it) → pm2 start → poll the health path (migrations run here) →
confirm pm2 shows the new release online with no restarts → record `previous` (unchanged when
redeploying the live sha), `pm2 save`, prune old releases. On failure: scan the new log lines for
"Error running migration" / the dev-mode prompt; if found print MIGRATION FAILED with those lines,
the note that migrations already committed in the batch are not undone, and the path of the
backup just taken; then switch back to the previous release (keeps the site up on the old code)
and exit 1. (Payload 3.x exits the process when a migration throws, so the new release never
answers; there is no "up but behind" state to stop in.)

### Docs

- New `docs/ci-cd-setup.md` (owner request at approval): the step-by-step one-time setup, written
  for the owner in the aaPanel terminal: what CI does; check the VPS (Node, pm2, python3, pg_dump,
  arch); create `app/{releases,shared/{media,logs,backups}}`; copy `.env` and `public/media` from
  the old checkout; add `MEDIA_DIR`; save `pm2 describe sargamela`; put `deploy.sh` on the server;
  set the `NEXT_PUBLIC_SERVER_URL` repo variable; first deploy; how to check it; how to go back to
  the old checkout. `docs/deploy.md` links to it instead of repeating it.

- `docs/deploy.md`: replace "Later deploys" with the CI + `deploy.sh` routine; add a one-time
  setup section (check VPS, create the folder layout, move media into `shared/media`, write
  `shared/.env` incl. `MEDIA_DIR`, put `deploy.sh` on the server, retire the aaPanel Node
  project and start under pm2, keep nginx pointing at the same port); note how this fits with the
  go-live (go-live first, then first `deploy.sh`, or go-live using the first CI build).
- `README.md`: replace the template's Vercel/self-hosting/production text with a short
  "Deploying" section (push → build → `./deploy.sh` on the VPS, link to `docs/deploy.md`) and a CI
  badge; drop template-only text that no longer applies.

## Builder's calls

1. **Backup before every deploy (proposed by me, not asked for).** `deploy.sh` runs `pg_dump` of
   `DATABASE_URL` from `shared/.env` into `shared/backups/<timestamp>-<sha>.sql.gz` before the
   switch, keeps the newest 10, and `--no-backup` skips it. Reason: the current guide backs up
   before every deploy, and switching builds back cannot undo a migration.
2. CI runs type-check and lint before building; the int test suite (needs Postgres) runs as a
   separate job with a Postgres service, and the build job waits for both. A failing check means
   no new build to deploy.
3. If the backup fails (no `pg_dump`, auth, version mismatch) `deploy.sh` stops before switching;
   `--no-backup` is the explicit override. One-time setup checks `pg_dump --version` against the
   server version.
4. `.env`: one-time setup copies `/www/wwwroot/sargamela.elabins.com/sargamela-v2/.env` to
   `shared/.env`, and copies (not moves) `public/media` from there to `shared/media`, so the old
   checkout still works as a fallback. Cutover: save `pm2 describe sargamela` (script, cwd, args)
   to `shared/old-process.txt`, turn off aaPanel's own start/restart for this project if it manages
   it (so it does not fight pm2 for port 3000), then run the first `./deploy.sh`: its normal
   `pm2 delete sargamela` + `pm2 start current/ecosystem.config.cjs` replaces the old process with
   the same name. Rollback before any new release is good = `pm2 delete sargamela` and start the
   old checkout again with the saved command (docs give it). Other pm2 apps are never touched. `shared/.env` gets one new line,
   `MEDIA_DIR=<root>/shared/media`; nothing else in it changes.
5. Health path: `/api/health`, a small new route that does one `payload.find` (`limit: 1`,
   `depth: 0`) and returns `{ ok: true }` without login, unless an existing route already does
   that without login.
6. `next.config.js` honours `NEXT_PUBLIC_SERVER_URL` (before the Vercel/localhost fallbacks) for
   `images.remotePatterns`. The `postbuild` step (`next-sitemap`) runs in CI as part of
   `pnpm build`, and its output in `public/` ships in `dist/public`.
7. `.next/cache` is not kept across releases (data caches refresh within 60 s; nothing relies on it).
8. Template `Dockerfile` / `docker-compose.yml` are left as they are (not used for prod; the
   template Dockerfile already expects standalone output). CI reads the Node version from `.nvmrc`.
9. `NEXT_PUBLIC_SERVER_URL` defaults to `https://sargamela.elabins.com`; per-event subdomains keep
   working because links are built from the request host (multi-event work).
