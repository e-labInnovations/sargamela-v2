/**
 * pm2 process definition for the production server.
 *
 * This file ships *inside* the deploy artifact, so `__dirname` resolves to the
 * concrete release directory (`.../app/releases/<sha>`) rather than to the
 * `current` symlink: Node resolves module paths through symlinks by default.
 * That is deliberate: a running process should be pinned to an identifiable
 * release, and `pm2 describe sargamela` should tell you which one.
 *
 * Because of that pin, a deploy must not `pm2 reload`/`startOrReload` a running
 * app: pm2 keeps the cwd and script the process was started with, so it would
 * restart the old release. deploy.sh deletes the app and starts it again:
 *
 *   pm2 delete sargamela
 *   pm2 start /www/wwwroot/sargamela.elabins.com/app/current/ecosystem.config.cjs --update-env
 */
// pm2 reads this file as CommonJS, so ESM imports are not an option.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('fs')
// eslint-disable-next-line @typescript-eslint/no-require-imports
const path = require('path')

/**
 * Which `node` runs the app. pm2 otherwise uses the Node it runs on itself, which on the VPS
 * is the server-wide default and may be a version Payload does not support. Set it per app
 * (other pm2 apps keep the default) with `SARGAMELA_NODE`, or with the absolute path to a
 * node binary in `shared/node-bin`. Neither set: pm2's own Node.
 */
function nodeInterpreter() {
  if (process.env.SARGAMELA_NODE) return process.env.SARGAMELA_NODE.trim()
  try {
    const fromFile = fs.readFileSync(path.join(__dirname, '../../shared/node-bin'), 'utf8').trim()
    if (fromFile) return fromFile
  } catch {
    // no shared/node-bin: use pm2's own Node
  }
  return undefined
}

const interpreter = nodeInterpreter()

module.exports = {
  apps: [
    {
      name: 'sargamela',
      cwd: __dirname,
      ...(interpreter ? { interpreter } : {}),
      // Next's standalone entrypoint. It sets NODE_ENV=production itself,
      // chdir()s to its own directory, and loads `.env` from there, which is
      // why deploy.sh symlinks shared/.env into every release.
      script: 'server.js',
      instances: 1,
      // Fork, not cluster: one process is plenty for this app.
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '1G',
      kill_timeout: 8000,
      env: {
        NODE_ENV: 'production',
        NODE_OPTIONS: '--no-deprecation',
        PORT: '3000',
        HOSTNAME: '127.0.0.1',
      },
      // Logs live in shared/, not in the release, so they survive deploys and
      // aren't wiped when an old release is pruned. Derived from __dirname
      // (releases/<sha>) rather than hardcoded, so the deploy root can move
      // without editing this file.
      error_file: path.join(__dirname, '../../shared/logs/pm2-error.log'),
      out_file: path.join(__dirname, '../../shared/logs/pm2-out.log'),
      merge_logs: true,
      time: true,
    },
  ],
}
