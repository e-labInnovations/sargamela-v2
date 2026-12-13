/**
 * Compares the legacy database with the imported one. Exit code 0 = all checks passed.
 * Run it right after the import, before the switch (a login re-hashes that user's password,
 * and any edit in the admin makes the databases differ on purpose).
 *
 *   LEGACY_DATABASE_URL=postgres://.../sargamela_legacy \
 *   DATABASE_URL=postgres://.../sargamela_new \
 *   NODE_ENV=production pnpm payload run scripts/verify-import.ts
 */
import { getPayload } from 'payload'

import { assertMigrated, describeDatabase, pg, readDatabaseUrls } from './lib/cli'
import { verifyLegacyImport } from './lib/verifyImport'

const main = async (): Promise<number> => {
  // Outside production, Payload pushes the dev schema into DATABASE_URL when it starts.
  if (process.env.NODE_ENV !== 'production') {
    throw new Error('run with NODE_ENV=production (otherwise Payload would push a dev schema)')
  }
  const { legacyUrl, targetUrl } = readDatabaseUrls()
  console.log(`legacy: ${describeDatabase(legacyUrl)}`)
  console.log(`new:    ${describeDatabase(targetUrl)}`)
  const source = new pg.Pool({ connectionString: legacyUrl, max: 2 })
  const target = new pg.Pool({ connectionString: targetUrl, max: 2 })
  try {
    // Checked before Payload starts, so it never runs migrations on a wrong database.
    await assertMigrated(target)
    const { default: config } = await import('@payload-config')
    const payload = await getPayload({ config })
    try {
      const report = await verifyLegacyImport({ source, target, payload, log: console.log })
      return report.failures.length === 0 ? 0 : 1
    } finally {
      await payload.destroy()
    }
  } finally {
    await source.end()
    await target.end()
  }
}

// Top-level await: `payload run` exits as soon as this module has been evaluated.
try {
  process.exit(await main())
} catch (error: unknown) {
  console.error('verify: ERROR')
  console.error(error)
  process.exit(1)
}
