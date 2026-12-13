/**
 * Guard for e2e seeding: it creates events and flips `isActive`, so it must only ever touch a
 * test or scratch database.
 */
const ALLOWED_DATABASE_NAME = /^(sargamela_test|sargamela_scratch[A-Za-z0-9_]*)$/

/** Database name of a Postgres connection URL (query string and credentials ignored). */
export const getDatabaseName = (databaseUrl: string): string => {
  const { pathname } = new URL(databaseUrl)
  return decodeURIComponent(pathname.replace(/^\/+/, ''))
}

/** Throws unless `databaseUrl` points at `sargamela_test` or a `sargamela_scratch*` database. */
export const assertTestDatabase = (databaseUrl: string | undefined): string => {
  if (!databaseUrl) {
    throw new Error(
      'e2e: DATABASE_URL is not set; point it at sargamela_test or sargamela_scratch*.',
    )
  }
  let name: string
  try {
    name = getDatabaseName(databaseUrl)
  } catch {
    throw new Error('e2e: DATABASE_URL is not a valid URL; refusing to run.')
  }
  if (!ALLOWED_DATABASE_NAME.test(name)) {
    throw new Error(
      `e2e: refusing to run against database "${name}". Use sargamela_test or sargamela_scratch*.`,
    )
  }
  return name
}
