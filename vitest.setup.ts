// Any setup scripts you might need go here

import { beforeAll } from 'vitest'

// Load .env files
import 'dotenv/config'

// Integration tests must never touch the app database (.env DATABASE_URL).
// Point them at an isolated test database instead.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:password@127.0.0.1:5432/sargamela_test'

const PROTECTED_DATABASES = ['sargamela_v2', 'sargamela']
const dbName = decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.replace(/^\/+/, ''))
if (PROTECTED_DATABASES.includes(dbName)) {
  throw new Error(
    `Refusing to run int tests against protected database "${dbName}". Set TEST_DATABASE_URL to a dedicated test database.`,
  )
}

// Every spec file starts with a permanent baseline super admin (see ensureBaselineSuperAdmin).
beforeAll(async () => {
  const [{ getPayload }, { default: config }, { ensureBaselineSuperAdmin }] = await Promise.all([
    import('payload'),
    import('@/payload.config'),
    import('./tests/int/helpers/users'),
  ])
  await ensureBaselineSuperAdmin(await getPayload({ config: await config }))
})
