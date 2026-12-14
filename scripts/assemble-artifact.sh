#!/usr/bin/env bash
# Assembles the deploy artifact from a finished `next build` (output: standalone)
# into sargamela-<sha>.tar.gz in the repo root. Fails if anything that must not
# ship (env files, uploaded media) or something that must ship (the linux sharp
# binary, when SARGAMELA_REQUIRE_LINUX_SHARP=1) is wrong.
#
# Usage: scripts/assemble-artifact.sh <sha>
set -euo pipefail

SHA="${1:?usage: assemble-artifact.sh <sha>}"
cd "$(dirname "$0")/.."

fail() {
  echo "::error::$*" >&2
  exit 1
}

[ -d .next/standalone ] || fail ".next/standalone missing: run the build first"

rm -rf dist
mkdir -p dist
# Next writes the traced server + node_modules here, but leaves the static
# chunks and public/ for us to place ourselves.
cp -R .next/standalone/. dist/
mkdir -p dist/.next
cp -R .next/static dist/.next/static

# public/ without media: uploads live outside the release (MEDIA_DIR).
mkdir -p dist/public
if [ -d public ]; then
  (cd public && tar -cf - --exclude='./media' .) | (cd dist/public && tar -xf -)
fi

cp ecosystem.config.cjs dist/

[ -f dist/server.js ] || fail "dist/server.js missing: the standalone build did not produce a server"

# The tracer decides what to copy by statically analysing path expressions, so
# a new path.resolve somewhere can silently pull a directory in. Fail loudly
# rather than ship secrets or uploads inside a release.
for forbidden in public/media media; do
  if [ -e "dist/$forbidden" ]; then
    fail "$forbidden leaked into the artifact: check outputFileTracingExcludes in next.config.js"
  fi
done
# Any env file at the top (.env, .env.local, .env.production.local, ...).
for leaked in dist/.env*; do
  if [ -e "$leaked" ] || [ -L "$leaked" ]; then
    fail "${leaked#dist/} leaked into the artifact: check outputFileTracingExcludes in next.config.js"
  fi
done

# payload.config.ts imports sharp at module scope, so a missing linux binary
# takes down the whole app on first boot. Only meaningful on the CI runner.
if [ "${SARGAMELA_REQUIRE_LINUX_SHARP:-}" = "1" ]; then
  # No `find | grep -q`: grep quitting early can SIGPIPE find, and pipefail
  # then reports a present package as missing. -print -quit stops at the
  # first hit.
  for pkg in sharp-linux-x64 sharp-libvips-linux-x64; do
    if [ -z "$(find dist -path "*@img/$pkg*" -print -quit)" ]; then
      fail "@img/$pkg missing from the traced output"
    fi
  done
fi

# One file, because the traced node_modules is tens of thousands of small files
# and a release asset has to be a single file anyway.
tar -czf "sargamela-${SHA}.tar.gz" -C dist .
rm -rf dist
ls -lh "sargamela-${SHA}.tar.gz"
