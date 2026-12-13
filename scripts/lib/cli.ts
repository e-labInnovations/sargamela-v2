import pg from 'pg'

/** `host:port/database` of a connection URL, without credentials (safe to print). */
export const describeDatabase = (url: string): string => {
  const parsed = new URL(url)
  return `${parsed.hostname}:${parsed.port || '5432'}/${decodeURIComponent(parsed.pathname.slice(1))}`
}

/** Reads LEGACY_DATABASE_URL (source) and DATABASE_URL (target); refuses if they are the same DB. */
export const readDatabaseUrls = (): { legacyUrl: string; targetUrl: string } => {
  const legacyUrl = process.env.LEGACY_DATABASE_URL
  const targetUrl = process.env.DATABASE_URL
  if (!legacyUrl) throw new Error('LEGACY_DATABASE_URL (the restored old database) is not set')
  if (!targetUrl) throw new Error('DATABASE_URL (the new, migrated database) is not set')
  if (describeDatabase(legacyUrl) === describeDatabase(targetUrl)) {
    throw new Error(
      `LEGACY_DATABASE_URL and DATABASE_URL are the same database (${describeDatabase(targetUrl)})`,
    )
  }
  return { legacyUrl, targetUrl }
}

/** Throws unless the target was built by `payload migrate` (the `initial` migration, no dev push). */
export const assertMigrated = async (target: pg.Pool) => {
  const { rows: tables } = await target.query<{ ok: boolean }>(
    `SELECT to_regclass('public.payload_migrations') IS NOT NULL AS ok`,
  )
  if (!tables[0].ok) {
    throw new Error('target has no payload_migrations table: run `payload migrate` on it first')
  }
  const { rows } = await target.query<{ name: string; batch: number | null }>(
    'SELECT name, batch FROM payload_migrations ORDER BY created_at',
  )
  if (!rows.some((row) => row.name.endsWith('_initial') && (row.batch ?? 0) > 0)) {
    throw new Error('target has not run the `initial` migration: run `payload migrate` on it first')
  }
  if (rows.some((row) => row.batch === -1)) {
    throw new Error(
      'target schema was pushed in dev mode (payload_migrations batch -1); use a fresh, migrated database',
    )
  }
}

export { pg }
