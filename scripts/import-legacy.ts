/**
 * One-time import of the legacy database into the new, empty, migrated database.
 *
 *   LEGACY_DATABASE_URL=postgres://.../sargamela_legacy \
 *   DATABASE_URL=postgres://.../sargamela_new \
 *   NODE_ENV=production pnpm payload run scripts/import-legacy.ts
 *
 * Reads LEGACY_DATABASE_URL only (read-only transaction); writes DATABASE_URL in one transaction;
 * refuses a target that holds any data. See scripts/lib/legacyImport.ts and docs/deploy.md.
 */
import { assertMigrated, describeDatabase, pg, readDatabaseUrls } from './lib/cli'
import { importLegacy } from './lib/legacyImport'

const main = async () => {
  const { legacyUrl, targetUrl } = readDatabaseUrls()
  console.log(`legacy (read only): ${describeDatabase(legacyUrl)}`)
  console.log(`target (written):   ${describeDatabase(targetUrl)}`)
  const source = new pg.Pool({ connectionString: legacyUrl, max: 2 })
  const target = new pg.Pool({ connectionString: targetUrl, max: 2 })
  try {
    await assertMigrated(target)
    await importLegacy({ source, target, log: console.log })
    console.log('import: done. Next: run scripts/verify-import.ts')
  } finally {
    await source.end()
    await target.end()
  }
}

// Top-level await: `payload run` exits as soon as this module has been evaluated.
try {
  await main()
  process.exit(0)
} catch (error: unknown) {
  console.error('import: FAILED, nothing was written.')
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
