#!/usr/bin/env bash
#
# Ship a CI-built artifact to the VPS and cut over to it.
#
# Nothing is built here. The artifact comes from .github/workflows/build.yml,
# which builds on linux/x64 so the traced native modules (sharp) match the
# server, and publishes sargamela-<sha>.tar.gz on the rolling `deploy-latest`
# prerelease. One-time server setup and the full runbook: docs/ci-cd-setup.md.
#
#   ./deploy.sh                     # newest build on the rolling release
#   ./deploy.sh <sha>               # a specific commit's build (short sha ok)
#   ./deploy.sh --file <path>       # a tarball (or .zip) you already have
#   ./deploy.sh --rollback          # back to the previous release (no backup)
#   ./deploy.sh --list              # what's on the server
#   ./deploy.sh --list-builds       # what's downloadable
#
#   --no-backup  (any position)     # skip the pre-deploy database dump
#
# sargamela-v2 is a public repo, so the artifact is an asset on the
# `deploy-latest` prerelease and downloads over plain HTTPS. No token, no gh,
# no credential of any kind lives on the server for this.
#
# Before a release goes live the database is dumped to
# shared/backups/<UTC timestamp>-<short sha>.sql.gz (newest 10 kept) using the
# DATABASE_URL in shared/.env. If the dump fails nothing is changed and the
# script exits 1; fix the cause or rerun with --no-backup.
#
# Runs on the VPS itself by default (DEPLOY_HOST=local), with no inbound SSH
# and no laptop in the loop. To drive it from your laptop over the VPN instead,
# set DEPLOY_HOST to an ssh host alias; the script then does the ssh and rsync
# itself and needs ssh + rsync locally (pg_dump and gzip are then needed on the
# server).
#
# Overridable: DEPLOY_HOST, DEPLOY_ROOT, DEPLOY_PORT, DEPLOY_HEALTH_PATH,
# DEPLOY_KEEP, DEPLOY_REPO, DEPLOY_RELEASE_TAG. (DEPLOY_APP exists for
# rehearsals only: ecosystem.config.cjs always starts the app as `sargamela`.)
#
# Database migrations are not run here. payload.config.ts sets
# `prodMigrations`, so pending migrations execute inside Payload's own
# initialisation, which the health check below deliberately triggers. A
# migration that throws makes Payload log `Error running migration <name>` and
# exit the process, so the new release never answers: the script then prints
# MIGRATION FAILED with those log lines, switches back to the previous release
# and exits 1. Migrations of the batch that ran before the failing one stay
# applied; the backup taken just before is the way back for those.

set -euo pipefail

REMOTE="${DEPLOY_HOST:-local}"
ROOT="${DEPLOY_ROOT:-/www/wwwroot/sargamela.elabins.com/app}"
APP="${DEPLOY_APP:-sargamela}"
PORT="${DEPLOY_PORT:-3000}"
HEALTH_PATH="${DEPLOY_HEALTH_PATH:-/api/health}"
KEEP="${DEPLOY_KEEP:-5}"
REPO="${DEPLOY_REPO:-e-labInnovations/sargamela-v2}"
RELEASE_TAG="${DEPLOY_RELEASE_TAG:-deploy-latest}"

LOCAL=0
[ "$REMOTE" = "local" ] && LOCAL=1

# --no-backup may sit anywhere on the line; strip it before the positional
# parsing below so `deploy.sh --no-backup <sha>` and `deploy.sh <sha> --no-backup`
# both work.
BACKUP=1
ARGS=()
for arg in "$@"; do
  if [ "$arg" = "--no-backup" ]; then BACKUP=0; else ARGS+=("$arg"); fi
done
set -- ${ARGS[@]+"${ARGS[@]}"}

die() { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }
log() { printf '\033[36m==>\033[0m %s\n' "$*"; }

REQUIRED_BINS="tar curl"
[ "$LOCAL" -eq 1 ] || REQUIRED_BINS="$REQUIRED_BINS ssh rsync"
# pg_dump/gzip are only needed when a deploy will back up; --list, --rollback
# and friends never dump. (Over ssh the server's own copy is checked remotely.)
case "${1:-}" in --list | --list-builds | --rollback) ;; *)
  if [ "$LOCAL" -eq 1 ] && [ "$BACKUP" -eq 1 ]; then REQUIRED_BINS="$REQUIRED_BINS pg_dump gzip"; fi
  ;;
esac
for bin in $REQUIRED_BINS; do
  command -v "$bin" >/dev/null || die "$bin is not installed"
done

# Make the target obvious: a DEPLOY_HOST inherited from a shell profile would
# otherwise send a deploy somewhere unexpected without a word.
log "target: $REMOTE ($ROOT)"

# ---------------------------------------------------------------- remote ops

# Everything that touches the server lives in one script fed to bash on stdin,
# so a deploy is a single SSH round trip and can't be left half-applied by a
# connection dropped mid-sequence.
remote() {
  if [ "$LOCAL" -eq 1 ]; then
    bash -s -- "$@"
  else
    ssh "$REMOTE" bash -s -- "$@"
  fi
}

# Helpers shared by the --rollback and cut-over scripts below; each script
# sets ROOT, APP, PORT and HEALTH_PATH before calling them. pm2 gets
# </dev/null everywhere: the script itself arrives on stdin, and anything that
# reads stdin would swallow the rest of it. (A function rather than a
# "$(cat <<EOF)" variable: bash 3.2 misparses quotes in a heredoc inside $(...).)
remote_lib() {
  cat <<'EOF'
set -euo pipefail

# "<status> <restart count> <release dir>" for $APP, "absent" if pm2 has no
# such app, "unreadable" if pm2 jlist gave no JSON at all. pm2 can print
# banners (update notices, "[PM2] Spawning PM2 daemon") ahead of the JSON, so
# the array is searched for rather than assumed to be the whole output.
app_state() {
  pm2 jlist </dev/null 2>/dev/null | python3 -c '
import json, os, sys
raw = sys.stdin.read()
dec = json.JSONDecoder()
apps = None
i = raw.find("[")
while i != -1:
    try:
        value, _ = dec.raw_decode(raw, i)
        if isinstance(value, list):
            apps = value
            break
    except ValueError:
        pass
    i = raw.find("[", i + 1)
if apps is None:
    print("unreadable")
    sys.exit(0)
for a in apps:
    if a.get("name") == sys.argv[1]:
        env = a.get("pm2_env") or {}
        print(env.get("status", "unknown"), env.get("restart_time", 0),
              os.path.basename(env.get("pm_cwd", "")) or "-")
        break
else:
    print("absent")
' "$APP" || echo "unreadable"
}

# True when nothing accepts connections on the port (curl exit 7 = refused).
# Any HTTP answer, or a connection that hangs, means someone owns it.
port_free() {
  local rc=0
  curl -s -m 3 -o /dev/null "http://127.0.0.1:${PORT}/" 2>/dev/null || rc=$?
  [ "$rc" -eq 7 ]
}

# pm2 pins a running app to the cwd and script it was first started with, and
# `startOrReload` keeps them: after the symlink flip a reload would restart the
# *old* release (ecosystem.config.cjs sets cwd to its real release directory).
# So stop it and start it again from the release `current` points at. In fork
# mode a reload is a restart anyway, so this costs no extra downtime.
#
# Between the two, the port must come free. If it does not, something outside
# this pm2 app (the old aaPanel project, an app under another pm2 name or
# PM2_HOME) is still serving it: the health check would then pass against the
# old site. Start nothing and return 2.
restart_current() {
  local _
  pm2 delete "$APP" </dev/null >/dev/null 2>&1 || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    port_free && break
    sleep 1
  done
  if ! port_free; then
    echo "something else is still serving :$PORT — stop the old site (aaPanel project / other pm2 name / other PM2_HOME) and rerun" >&2
    return 2
  fi
  pm2 start "$ROOT/current/ecosystem.config.cjs" --update-env </dev/null
}

# Payload initialises lazily: on the first request that touches it, which is
# also when prodMigrations run. Poll until it answers. Generous window: a
# migration on a large table is slow, and that is not a failure. If the
# caller defines give_up_early and it succeeds, stop waiting: there is no
# point in two more minutes once the log already says why it cannot answer.
wait_healthy() {
  local _
  for _ in $(seq 1 60); do
    if curl -fs -m 10 -o /dev/null "http://127.0.0.1:${PORT}${HEALTH_PATH}"; then
      return 0
    fi
    if declare -F give_up_early >/dev/null && give_up_early; then
      return 1
    fi
    sleep 2
  done
  return 1
}

# After the health check passes: pm2 must show $APP online, started from the
# expected release, and not restarted since it was started (a crash loop can
# answer a request between two crashes). $1 = release, $2 = restart count
# right after the start.
pm2_ok() {
  local want="$1" base="$2" state status restarts release
  state="$(app_state)"
  case "$state" in
    unreadable)
      echo "warning: could not read 'pm2 jlist'; skipping the pm2 status check (run 'pm2 ls' yourself)" >&2
      return 0
      ;;
    absent)
      echo "pm2 has no app named $APP" >&2
      return 1
      ;;
  esac
  read -r status restarts release <<<"$state"
  if [ "$release" != "$want" ]; then
    echo "pm2 is running release '$release', expected $want" >&2
    return 1
  fi
  if [ "$status" != "online" ]; then
    echo "pm2 shows $APP as '$status', not online" >&2
    return 1
  fi
  case "$base" in '' | *[!0-9]*) base=0 ;; esac
  if [ "$restarts" -gt "$base" ] 2>/dev/null; then
    echo "$APP restarted $((restarts - base)) time(s) during the health check: it is crash-looping" >&2
    return 1
  fi
}

# Restart count of $APP right now, or 0.
restart_count() {
  local state
  state="$(app_state)"
  case "$state" in unreadable | absent) echo 0 ;; *) echo "$state" | cut -d' ' -f2 ;; esac
}
EOF
}

# The release's asset list. Public repo, so this is an unauthenticated GET.
release_json() {
  curl -fsS -H 'Accept: application/vnd.github+json' \
    "https://api.github.com/repos/$REPO/releases/tags/$RELEASE_TAG"
}

# python3 rather than jq: it's on every Debian/Ubuntu box, jq often isn't.
# Prints "<name> <url>" for the newest asset whose name starts with
# sargamela-<prefix>; an empty prefix means "the newest build there is".
newest_asset() {
  python3 -c '
import json, sys
prefix = "sargamela-" + (sys.argv[1] if len(sys.argv) > 1 else "")
assets = [a for a in json.load(sys.stdin).get("assets", [])
          if a["name"].startswith(prefix) and a["name"].endswith(".tar.gz")]
if not assets:
    sys.exit(1)
newest = max(assets, key=lambda a: a["created_at"])
print(newest["name"], newest["browser_download_url"])
' "$1"
}

# A release name becomes a directory under releases/ that gets rm -rf'd and
# replaced, so it must be a plain non-empty sha: nothing empty, no slashes, no
# dots.
valid_sha() { [[ "$1" =~ ^[A-Za-z0-9]+$ ]]; }

case "${1:-}" in
  --list)
    remote "$ROOT" <<'EOF'
set -euo pipefail
ROOT="$1"
echo "current  -> $(readlink -f "$ROOT/current" 2>/dev/null || echo '(none)')"
echo "previous -> $(cat "$ROOT/shared/previous" 2>/dev/null || echo '(none)')"
echo
echo "releases (newest first):"
ls -1t "$ROOT/releases" 2>/dev/null || echo "  (none)"
EOF
    exit 0
    ;;

  --list-builds)
    command -v python3 >/dev/null || die "python3 is required to list builds"
    log "builds on $REPO@$RELEASE_TAG (newest first)"
    release_json | python3 -c '
import json, sys
assets = [a for a in json.load(sys.stdin).get("assets", []) if a["name"].endswith(".tar.gz")]
for a in sorted(assets, key=lambda a: a["created_at"], reverse=True):
    print("  %-26s %6.0f MB  %s" % (a["name"], a["size"] / 1e6, a["created_at"]))
'
    exit 0
    ;;

  --rollback)
    log "rolling back on $REMOTE"
    {
      remote_lib
      cat <<'EOF'
ROOT="$1"; APP="$2"; PORT="$3"; HEALTH_PATH="$4"

PREV="$(cat "$ROOT/shared/previous" 2>/dev/null || true)"
[ -n "$PREV" ] || { echo "no previous release recorded" >&2; exit 1; }
[[ "$PREV" =~ ^[A-Za-z0-9]+$ ]] || { echo "shared/previous holds '$PREV', not a release name" >&2; exit 1; }
[ -d "$ROOT/releases/$PREV" ] || { echo "previous release $PREV is gone" >&2; exit 1; }

CURRENT="$(basename "$(readlink -f "$ROOT/current")")"
WAS="$(app_state)"
ln -sfn "$ROOT/releases/$PREV" "$ROOT/current"
echo "$CURRENT" > "$ROOT/shared/previous"

rc=0
restart_current || rc=$?
if [ "$rc" -eq 2 ]; then
  # Put everything back the way it was.
  ln -sfn "$ROOT/releases/$CURRENT" "$ROOT/current"
  echo "$PREV" > "$ROOT/shared/previous"
  case "$WAS" in
    online\ *) pm2 start "$ROOT/current/ecosystem.config.cjs" --update-env </dev/null >/dev/null 2>&1 || true ;;
  esac
  echo "rollback aborted; current is still $CURRENT" >&2
  exit 1
fi
[ "$rc" -eq 0 ] || { echo "pm2 could not start $PREV" >&2; exit 1; }
BASE="$(restart_count)"

echo "waiting for $APP to answer..."
if ! wait_healthy || ! pm2_ok "$PREV" "$BASE"; then
  echo "switched to $PREV but it does not answer on :$PORT$HEALTH_PATH" >&2
  echo "--- recent logs ---" >&2
  pm2 logs "$APP" --lines 40 --nostream </dev/null >&2 || true
  exit 1
fi
pm2 save </dev/null >/dev/null 2>&1 || true
echo "rolled back to $PREV"
EOF
    } | remote "$ROOT" "$APP" "$PORT" "$HEALTH_PATH"
    exit 0
    ;;
esac

# ------------------------------------------------------------ fetch artifact

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

if [ "${1:-}" = "--file" ]; then
  # Hand-downloaded artifact. Accept the .zip a browser might wrap it in, so
  # the file straight out of ~/Downloads works.
  SRC="${2:-}"
  [ -n "$SRC" ] && [ -f "$SRC" ] || die "--file needs a path to an artifact (.zip or .tar.gz)"

  case "$SRC" in
    *.zip)
      command -v unzip >/dev/null || die "unzip is not installed"
      log "unpacking $(basename "$SRC")"
      unzip -q "$SRC" -d "$STAGE"
      TARBALL="$(find "$STAGE" -name 'sargamela-*.tar.gz' -type f | head -1)"
      [ -n "$TARBALL" ] || die "no sargamela-*.tar.gz inside $SRC"
      ;;
    *.tar.gz) TARBALL="$SRC" ;;
    *) die "expected a .zip or .tar.gz, got $SRC" ;;
  esac
else
  command -v python3 >/dev/null || die "python3 is required to resolve the download URL"

  WANT="${1:-}"
  if [ -n "$WANT" ]; then
    valid_sha "$WANT" || die "'$WANT' is not a commit sha"
    log "looking up the build for $WANT"
  else
    log "looking up the newest build on $RELEASE_TAG"
  fi

  META="$(release_json | newest_asset "$WANT")" \
    || die "no matching build on $REPO@$RELEASE_TAG — try --list-builds"

  NAME="${META%% *}"
  URL="${META##* }"

  log "downloading $NAME"
  # Public repo: no Authorization header, no gh, nothing to leak.
  curl -fSL --progress-bar -o "$STAGE/$NAME" "$URL" || die "download failed"
  TARBALL="$STAGE/$NAME"

  # A truncated download looks exactly like a corrupt archive; find out now
  # rather than half way through unpacking over the release directory.
  tar -tzf "$TARBALL" >/dev/null 2>&1 || die "$NAME is not a valid tarball — transfer truncated?"
fi

SHA="$(basename "$TARBALL" .tar.gz)"; SHA="${SHA#sargamela-}"
valid_sha "$SHA" || die "can't tell the release from '$(basename "$TARBALL")': expected sargamela-<sha>.tar.gz"
SHORT="${SHA:0:7}"
log "release $SHORT ($(du -h "$TARBALL" | cut -f1))"

# ------------------------------------------------------------------- upload

if [ "$LOCAL" -eq 1 ]; then
  log "staging artifact"
  # Guard against cp'ing a file onto itself when --file already points at the
  # staging path.
  if [ "$(cd "$(dirname "$TARBALL")" && pwd)/$(basename "$TARBALL")" != "/tmp/sargamela-${SHA}.tar.gz" ]; then
    cp "$TARBALL" "/tmp/sargamela-${SHA}.tar.gz"
  fi
else
  log "uploading to $REMOTE"
  rsync -h --progress "$TARBALL" "$REMOTE:/tmp/sargamela-${SHA}.tar.gz"
fi

# ------------------------------------------------------------------ cut over

log "unpacking and restarting"
{
  remote_lib
  cat <<'EOF'
ROOT="$1"; APP="$2"; PORT="$3"; HEALTH_PATH="$4"; SHA="$5"; KEEP="$6"; BACKUP="$7"

[[ "$SHA" =~ ^[A-Za-z0-9]+$ ]] || { echo "bad release name '$SHA'" >&2; exit 1; }

REL="$ROOT/releases/$SHA"
TARBALL="/tmp/sargamela-${SHA}.tar.gz"

[ -d "$ROOT/shared" ] || { echo "$ROOT/shared missing — run the one-time setup in docs/ci-cd-setup.md" >&2; rm -f "$TARBALL"; exit 1; }

# Database backup, taken before anything on disk or in pm2 changes so a failed
# dump leaves the server exactly as it was. DATABASE_URL is read out of
# shared/.env line by line (the file is never sourced: it is not guaranteed to
# be valid shell) and is never printed, since it carries the password.
BACKUP_FILE=""
if [ "$BACKUP" -eq 1 ]; then
  backup_failed() {
    [ -n "${1:-}" ] && rm -f "$1"
    rm -f "$TARBALL"
    echo "backup failed — nothing changed; fix it or rerun with --no-backup" >&2
    exit 1
  }
  command -v pg_dump >/dev/null || { echo "pg_dump is not installed" >&2; backup_failed; }
  command -v gzip >/dev/null || { echo "gzip is not installed" >&2; backup_failed; }

  DB_LINE="$(grep -E '^[[:space:]]*(export[[:space:]]+)?DATABASE_URL[[:space:]]*=' "$ROOT/shared/.env" 2>/dev/null | tail -n 1 || true)"
  DB_URL="${DB_LINE#*=}"
  DB_URL="${DB_URL%$'\r'}"
  DB_URL="${DB_URL#"${DB_URL%%[![:space:]]*}"}"
  case "$DB_URL" in
    \"*) DB_URL="${DB_URL#\"}"; DB_URL="${DB_URL%%\"*}" ;;
    \'*) DB_URL="${DB_URL#\'}"; DB_URL="${DB_URL%%\'*}" ;;
    *) DB_URL="${DB_URL%%[[:space:]]#*}"; DB_URL="${DB_URL%"${DB_URL##*[![:space:]]}"}" ;;
  esac
  [ -n "$DB_URL" ] || { echo "no DATABASE_URL found in $ROOT/shared/.env" >&2; backup_failed; }

  # A dump holds the whole database, password hashes included: root only.
  mkdir -p "$ROOT/shared/backups"
  chmod 700 "$ROOT/shared/backups"
  BACKUP_FILE="$ROOT/shared/backups/$(date -u +%Y%m%d-%H%M%S)-${SHA:0:7}.sql.gz"
  echo "backing up the database to $BACKUP_FILE"
  # umask 077 in a subshell: the file is created 0600; pipefail (inherited) still reports a pg_dump failure.
  # </dev/null: like pm2, pg_dump (or a wrapper around it) must not eat this script from stdin.
  if ! ( umask 077; pg_dump "$DB_URL" </dev/null | gzip > "$BACKUP_FILE" ); then
    backup_failed "$BACKUP_FILE"
  fi
  unset DB_URL DB_LINE

  # Keep the newest 10 dumps.
  ls -1t "$ROOT"/shared/backups/*.sql.gz 2>/dev/null | tail -n +11 | while read -r old; do rm -f "$old"; done
fi

# Test the symlink itself, not the path: `readlink -f` happily resolves a
# missing final component, so on the very first deploy — when `current` does
# not exist yet — it returns "<root>/current" and the basename of that is the
# literal string "current". That would get written to shared/previous as a
# rollback target that is not a release.
PREV=""
if [ -L "$ROOT/current" ]; then
  PREV="$(basename "$(readlink -f "$ROOT/current")")"
fi

# Where to go back to if this release fails. Redeploying the live release
# (config change, recovering a botched start) must not make `previous` point at
# itself: keep the one already recorded.
if [ -n "$PREV" ] && [ "$PREV" = "$SHA" ]; then
  ROLLBACK_TO="$(cat "$ROOT/shared/previous" 2>/dev/null || true)"
else
  ROLLBACK_TO="$PREV"
fi

# Whether the app was running before, so an aborted deploy can put it back.
WAS="$(app_state)"

if [ "$PREV" = "$SHA" ] && [ -d "$REL" ]; then
  # Never rm -rf the directory the running process lives in. The same sha is
  # the same build, so the unpacked copy is reused and only restarted.
  echo "release $SHA is already live; restarting it as it is"
  rm -f "$TARBALL"
else
  # Unpack next to the target and swap it in, so a failed unpack leaves any
  # existing copy of this release untouched.
  INCOMING="$ROOT/releases/.incoming-$SHA"
  rm -rf "$INCOMING"
  mkdir -p "$INCOMING"
  if ! tar -xzf "$TARBALL" -C "$INCOMING"; then
    rm -rf "$INCOMING" "$TARBALL"
    echo "unpacking failed — nothing changed" >&2
    exit 1
  fi
  rm -f "$TARBALL"
  rm -rf "$REL"
  mv "$INCOMING" "$REL"
fi

# Wire the release to the state that outlives it. Next's standalone server
# chdir()s to its own directory and loads .env from there. Uploads need no
# symlink: they live wherever MEDIA_DIR (in shared/.env) points.
ln -sfn "$ROOT/shared/.env" "$REL/.env"

# Remember where the logs end now, so only what this release writes is scanned.
LOGS=("$ROOT/shared/logs/pm2-out.log" "$ROOT/shared/logs/pm2-error.log")
LOG_START=()
for f in "${LOGS[@]}"; do LOG_START+=("$( [ -f "$f" ] && wc -c <"$f" | tr -d ' ' || echo 0 )"); done

new_log_lines() {
  local i
  for i in "${!LOGS[@]}"; do
    [ -f "${LOGS[$i]}" ] || continue
    tail -c +"$(( LOG_START[i] + 1 ))" "${LOGS[$i]}"
  done
}

# Payload logs a failed migration and exits the process; a database that was
# once changed by `payload dev` (schema push) makes it ask an interactive
# question instead, which under pm2 also ends the process. pm2 restarts it and
# it fails the same way each time, so show the first occurrence (colour codes
# stripped, long lines cut: the message can carry the whole migration's SQL)
# and count the rest.
MIGRATION_RE='Error running migration|run Payload in dev mode'
migration_lines() {
  { new_log_lines | sed $'s/\033\\[[0-9;?]*[A-Za-z]//g' | awk -v re="$MIGRATION_RE" '$0 ~ re { n = 9 } n > 0 { print; if (--n == 0) exit }' | cut -c 1-300; } 2>/dev/null || true
}
migration_count() {
  { new_log_lines | grep -c -E "$MIGRATION_RE"; } 2>/dev/null || true
}
# A failed migration fails the same way on every restart, and the dev-mode
# question never gets an answer (it waits on stdin for ever): stop waiting as
# soon as either shows up.
give_up_early() {
  [ "$WAITING_FOR" = "$SHA" ] && [ -n "$(migration_lines)" ]
}
WAITING_FOR="$SHA"

ln -sfn "$REL" "$ROOT/current"

rc=0
restart_current || rc=$?
if [ "$rc" -eq 2 ]; then
  # Nothing was started. Put back what was there.
  if [ -n "$PREV" ] && [ -d "$ROOT/releases/$PREV" ]; then
    ln -sfn "$ROOT/releases/$PREV" "$ROOT/current"
    case "$WAS" in
      online\ *)
        echo "restarting $PREV, which was running before" >&2
        pm2 start "$ROOT/current/ecosystem.config.cjs" --update-env </dev/null >/dev/null 2>&1 || true
        ;;
    esac
    echo "deploy aborted; current is $PREV again" >&2
  else
    rm -f "$ROOT/current"
    echo "deploy aborted; nothing is current (first deploy)" >&2
  fi
  exit 1
fi

fail() {
  echo "$1" >&2

  # Read the logs before switching back: the old release writes to the same
  # files.
  local mig
  mig="$(migration_lines)"
  if [ -z "$mig" ]; then
    echo "--- log lines from this release (last 40) ---" >&2
    { new_log_lines | tail -n 40 | cut -c 1-300 >&2; } 2>/dev/null || true
  else
    {
      echo
      echo "#################################################################"
      echo "###                    MIGRATION FAILED                       ###"
      echo "#################################################################"
      echo "$mig"
      local seen
      seen="$(migration_count)"
      [ "${seen:-0}" -gt 1 ] 2>/dev/null && echo "(seen $seen times: pm2 restarted it and it failed again each time)"
      echo "Full log: $ROOT/shared/logs/pm2-out.log and pm2-error.log"
      echo
      if grep -q 'run Payload in dev mode' <<<"$mig"; then
        echo "The database was changed by 'payload dev' (a dev push: payload_migrations has a"
        echo "batch -1 row). Payload asks whether to go on and, under pm2, waits for an answer"
        echo "for ever. No migration ran. Get a developer; see the batch = -1 check in"
        echo "docs/ci-cd-setup.md, section 10."
      else
        echo "Migrations that ran before the failing one in this batch are committed;"
        echo "switching back to the old code does NOT undo them."
      fi
      if [ -n "$BACKUP_FILE" ]; then
        echo "The database as it was before this deploy: $BACKUP_FILE"
      else
        echo "No backup was taken for this deploy (--no-backup)."
      fi
      echo "How to restore it: docs/ci-cd-setup.md, section 'Backups', and"
      echo "'Roll back a later deploy' in docs/deploy.md."
      echo
    } >&2
  fi

  if [ -n "$ROLLBACK_TO" ] && [ -d "$ROOT/releases/$ROLLBACK_TO" ]; then
    echo "rolling back to $ROLLBACK_TO" >&2
    ln -sfn "$ROOT/releases/$ROLLBACK_TO" "$ROOT/current"
    local rrc=0 base
    restart_current || rrc=$?
    if [ "$rrc" -eq 0 ]; then
      WAITING_FOR="$ROLLBACK_TO"
      base="$(restart_count)"
      if wait_healthy && pm2_ok "$ROLLBACK_TO" "$base"; then
        echo "$ROLLBACK_TO is answering again" >&2
      else
        echo "$ROLLBACK_TO does not answer either: check 'pm2 logs $APP'" >&2
      fi
      pm2 save </dev/null >/dev/null 2>&1 || true
    else
      echo "could not start $ROLLBACK_TO" >&2
    fi
  else
    echo "no previous release to roll back to" >&2
  fi
  [ -n "$mig" ] && echo "MIGRATION FAILED (details above)" >&2
  exit 1
}

[ "$rc" -eq 0 ] || fail "pm2 could not start $SHA"
BASE="$(restart_count)"

echo "waiting for $APP to answer (this is where migrations run)..."
wait_healthy || fail "health check failed: $SHA did not answer on :$PORT$HEALTH_PATH"
pm2_ok "$SHA" "$BASE" || fail "health check answered, but pm2 does not show $SHA running steadily"

MIG="$(migration_lines)"
if [ -n "$MIG" ]; then
  echo "warning: the log has migration errors although $SHA answers:" >&2
  echo "$MIG" >&2
fi

if [ -n "$PREV" ] && [ "$PREV" != "$SHA" ]; then
  echo "$PREV" > "$ROOT/shared/previous"
fi
pm2 save </dev/null >/dev/null 2>&1 || true

# Keep a few releases back so --rollback has somewhere to go. Never prune the
# live one or the rollback target.
CURRENT_NAME="$(basename "$(readlink -f "$ROOT/current")")"
cd "$ROOT/releases"
ls -1t | tail -n "+$((KEEP + 1))" | while read -r old; do
  if [ "$old" = "$CURRENT_NAME" ] || [ "$old" = "$PREV" ] || [ "$old" = "$ROLLBACK_TO" ]; then
    continue
  fi
  echo "pruning $old"
  rm -rf "$old"
done

echo "live: $SHA"
EOF
} | remote "$ROOT" "$APP" "$PORT" "$HEALTH_PATH" "$SHA" "$KEEP" "$BACKUP"

log "deployed $SHORT"
