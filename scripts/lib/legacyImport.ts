/**
 * One-time import of the legacy (pre multi-tenant, integer ids) Sargamela database into a new,
 * empty database built by the `initial` migration (uuid ids, `events` tenant collection).
 *
 * Raw SQL on purpose: no Payload hooks, access control, lock checks, slug validators or
 * revalidation run during the copy. The legacy database is only read (read-only transaction).
 *
 * How it works:
 * - Every legacy table is either imported (same table name, or `settings*` / `seo*` ->
 *   `event_settings*` / `event_seo*`) or listed in `SKIPPED_TABLES`. An unknown legacy table
 *   stops the import before anything is written.
 * - Rows whose legacy id is an integer get a new UUID. The UUID is derived from
 *   (legacy table, legacy id) (UUID v5), so `verify-import` can recompute the old -> new map.
 * - Every foreign key column (taken from the legacy schema's FK constraints: relationships,
 *   uploads, array `_parent_id`, rels `parent_id` / `<collection>_id`) is rewritten through
 *   that map. References inside JSON (rich text upload / relationship / link nodes:
 *   `{ relationTo, value }`) are rewritten too.
 * - Integer ids of rels / hasMany-select tables are not referenced anywhere; the new database
 *   numbers them itself. String ids (array and block rows) are kept.
 * - The event `Sargamela 2026-27` is created (active, unlocked, no domains) and every column
 *   that references `events` (`tenant_id`, `version_tenant_id`) is set to it.
 * - Every imported user becomes a `super-admin` (the legacy app had no roles).
 * - Everything is written in ONE transaction, which refuses to start when the target already
 *   holds any row (other than `payload_migrations`).
 */
import crypto from 'crypto'

import type pg from 'pg'

export const FIRST_EVENT = { name: 'Sargamela 2026-27', slug: 'sargamela-2026-27' } as const

/** Legacy tables that are deliberately not imported, with the reason. */
export const SKIPPED_TABLES: Readonly<Record<string, string>> = {
  payload_preferences: 'admin UI state (column widths, list sorting); admins start fresh',
  payload_preferences_rels: 'belongs to payload_preferences',
  payload_locked_documents: 'edit locks of open admin tabs; stale after the move',
  payload_locked_documents_rels: 'belongs to payload_locked_documents',
  users_sessions: 'login sessions; admins log in again',
  payload_migrations: 'the new database records its own `initial` migration',
  payload_jobs: 'job queue state; the app configures no tasks and imports run synchronously',
  payload_jobs_log: 'belongs to payload_jobs',
  payload_kv: 'Payload internal key-value cache',
  exports: 'CSV export requests (temporary download files); export again when needed',
  exports_texts: 'belongs to exports',
}

/** Namespace for the deterministic legacy-id -> UUID mapping (UUID v5). Never change it. */
const LEGACY_ID_NAMESPACE = 'f3b6c1de-5a4e-4c1b-9a7e-2d8f61c0b9a4'

export type Log = (message: string) => void

type Queryable = Pick<pg.Pool, 'query'> | Pick<pg.PoolClient, 'query'>

export type Column = {
  name: string
  dataType: string
  nullable: boolean
  defaultExpr: string | null
}

export type TableSchema = {
  name: string
  columns: Map<string, Column>
  /** column -> referenced table (all FKs in these schemas are single column, to `id`) */
  foreignKeys: Map<string, string>
}

export type Schema = Map<string, TableSchema>

export type IdStrategy =
  /** legacy integer id -> new UUID (v5 of legacy table + id) */
  | 'uuid'
  /** id is a serial integer in the target and nothing references it: the target numbers it */
  | 'serial'
  /** string id (array / block rows): kept as is */
  | 'keep'

export type TablePlan = {
  legacy: string
  target: string
  idStrategy: IdStrategy
  /** legacy FK column -> legacy referenced table */
  foreignKeys: Map<string, string>
  jsonColumns: Set<string>
  /** target columns that reference `events` (tenant) */
  tenantColumns: string[]
  /** FK columns that reference the table itself (inserted NULL, then updated) */
  selfReferences: string[]
  /** target columns that are NOT NULL with a default, for legacy NULLs (legacy globals) */
  defaultedColumns: Map<string, string>
}

export type ImportPlan = {
  /** in insert order (referenced tables first) */
  tables: TablePlan[]
  skipped: { table: string; reason: string }[]
}

export type TableCount = { legacy: number; imported: number }

export type ImportResult = {
  eventId: string
  counts: Record<string, TableCount>
  skipped: { table: string; rows: number; reason: string }[]
}

const quote = (identifier: string) => `"${identifier.replace(/"/g, '""')}"`

/** Target table name for a legacy table: the legacy globals became per-event collections. */
export const targetTableName = (legacyTable: string): string => {
  if (/^(settings|seo)(_|$)/.test(legacyTable)) return `event_${legacyTable}`
  return legacyTable
}

/** Collection slug (as used in `relationTo`) -> legacy table name. */
export const tableForSlug = (slug: string): string =>
  slug
    .replace(/-/g, '_')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()

const uuidV5 = (name: string): string => {
  const namespace = Buffer.from(LEGACY_ID_NAMESPACE.replace(/-/g, ''), 'hex')
  const hash = crypto.createHash('sha1').update(namespace).update(name).digest()
  hash[6] = (hash[6] & 0x0f) | 0x50
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = hash.subarray(0, 16).toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** The new UUID of a legacy row, e.g. `legacyUuid('participants', 6)`. */
export const legacyUuid = (legacyTable: string, legacyId: number | string): string =>
  uuidV5(`${legacyTable}:${legacyId}`)

export const readSchema = async (db: Queryable): Promise<Schema> => {
  const schema: Schema = new Map()
  const { rows: columns } = await db.query<{
    table_name: string
    column_name: string
    data_type: string
    is_nullable: 'YES' | 'NO'
    column_default: string | null
  }>(
    `SELECT c.table_name, c.column_name, c.data_type, c.is_nullable, c.column_default
     FROM information_schema.columns c
     JOIN information_schema.tables t
       ON t.table_schema = c.table_schema AND t.table_name = c.table_name
     WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
     ORDER BY c.table_name, c.ordinal_position`,
  )
  for (const column of columns) {
    let table = schema.get(column.table_name)
    if (!table) {
      table = { name: column.table_name, columns: new Map(), foreignKeys: new Map() }
      schema.set(column.table_name, table)
    }
    table.columns.set(column.column_name, {
      name: column.column_name,
      dataType: column.data_type,
      nullable: column.is_nullable === 'YES',
      defaultExpr: column.column_default,
    })
  }

  const { rows: fks } = await db.query<{
    child: string
    columns: string[]
    parent: string
    parent_columns: string[]
  }>(
    `SELECT c.conrelid::regclass::text AS child,
            array_agg(a.attname::text ORDER BY k.ord) AS columns,
            c.confrelid::regclass::text AS parent,
            array_agg(af.attname::text ORDER BY k.ord) AS parent_columns
     FROM pg_constraint c
     JOIN pg_namespace n ON n.oid = c.connamespace AND n.nspname = 'public'
     CROSS JOIN LATERAL unnest(c.conkey, c.confkey) WITH ORDINALITY AS k(attnum, fattnum, ord)
     JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
     JOIN pg_attribute af ON af.attrelid = c.confrelid AND af.attnum = k.fattnum
     WHERE c.contype = 'f'
     GROUP BY c.oid, c.conrelid, c.confrelid`,
  )
  for (const fk of fks) {
    const child = fk.child.replace(/^"|"$/g, '')
    const parent = fk.parent.replace(/^"|"$/g, '')
    if (fk.columns.length !== 1 || fk.parent_columns[0] !== 'id') {
      throw new Error(
        `unsupported foreign key ${child}(${fk.columns.join(', ')}) -> ${parent}(${fk.parent_columns.join(', ')})`,
      )
    }
    schema.get(child)?.foreignKeys.set(fk.columns[0], parent)
  }
  return schema
}

const isInteger = (column: Column | undefined) =>
  column !== undefined && ['integer', 'bigint', 'smallint'].includes(column.dataType)

/**
 * Classifies every legacy table and checks that legacy and target schemas line up. Throws on
 * anything it doesn't know how to copy, so a surprise in a fresh prod dump stops the import
 * before it writes anything.
 */
export const buildPlan = (source: Schema, target: Schema): ImportPlan => {
  const problems: string[] = []
  const skipped: ImportPlan['skipped'] = []
  const plans = new Map<string, TablePlan>()

  for (const legacy of [...source.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    if (SKIPPED_TABLES[legacy.name]) {
      skipped.push({ table: legacy.name, reason: SKIPPED_TABLES[legacy.name] })
      continue
    }
    const targetName = targetTableName(legacy.name)
    const targetTable = target.get(targetName)
    if (!targetTable) {
      problems.push(
        `legacy table "${legacy.name}" has no target table "${targetName}" and is not in SKIPPED_TABLES`,
      )
      continue
    }

    for (const column of legacy.columns.values()) {
      const targetColumn = targetTable.columns.get(column.name)
      if (!targetColumn) {
        problems.push(`column ${legacy.name}.${column.name} does not exist in ${targetName}`)
      } else if (
        column.name !== 'id' &&
        !legacy.foreignKeys.has(column.name) &&
        column.dataType !== targetColumn.dataType
      ) {
        // Only ids and foreign keys change type (integer -> uuid); anything else is unexpected.
        problems.push(
          `column ${legacy.name}.${column.name} is ${column.dataType} but ${targetName}.${column.name} is ${targetColumn.dataType}`,
        )
      }
    }

    const legacyId = legacy.columns.get('id')
    const targetId = targetTable.columns.get('id')
    let idStrategy: IdStrategy
    if (!legacyId || !targetId) {
      problems.push(`${legacy.name} has no id column`)
      continue
    } else if (isInteger(legacyId) && targetId.dataType === 'uuid') {
      idStrategy = 'uuid'
    } else if (
      isInteger(legacyId) &&
      isInteger(targetId) &&
      targetId.defaultExpr?.startsWith('nextval(')
    ) {
      idStrategy = 'serial'
    } else if (legacyId.dataType === targetId.dataType && !isInteger(legacyId)) {
      idStrategy = 'keep'
    } else {
      problems.push(
        `${legacy.name}.id: no rule for ${legacyId.dataType} -> ${targetId.dataType} (${targetName})`,
      )
      continue
    }

    const tenantColumns = [...targetTable.foreignKeys]
      .filter(([column, parent]) => parent === 'events' && !legacy.columns.has(column))
      .map(([column]) => column)

    // Target-only columns must be nullable, defaulted or the tenant.
    for (const column of targetTable.columns.values()) {
      if (legacy.columns.has(column.name) || tenantColumns.includes(column.name)) continue
      if (!column.nullable && column.defaultExpr === null) {
        problems.push(
          `target column ${targetName}.${column.name} is NOT NULL and has no legacy source`,
        )
      }
    }

    // Every target FK must mirror a legacy FK (else ids would be copied unmapped).
    for (const [column, parent] of targetTable.foreignKeys) {
      if (tenantColumns.includes(column)) continue
      const legacyParent = legacy.foreignKeys.get(column)
      if (!legacyParent || targetTableName(legacyParent) !== parent) {
        problems.push(
          `target FK ${targetName}.${column} -> ${parent} has no matching legacy FK (legacy: ${legacyParent ?? 'none'})`,
        )
      }
    }

    const defaultedColumns = new Map<string, string>()
    for (const column of legacy.columns.values()) {
      const targetColumn = targetTable.columns.get(column.name)
      if (column.name === 'id' || !targetColumn) continue
      if (column.nullable && !targetColumn.nullable) {
        if (targetColumn.defaultExpr === null) {
          problems.push(
            `${targetName}.${column.name} is NOT NULL without default but legacy allows NULL`,
          )
        } else {
          defaultedColumns.set(column.name, targetColumn.defaultExpr)
        }
      }
    }

    plans.set(legacy.name, {
      legacy: legacy.name,
      target: targetName,
      idStrategy,
      foreignKeys: new Map(legacy.foreignKeys),
      jsonColumns: new Set(
        [...legacy.columns.values()]
          .filter((c) => c.dataType === 'jsonb' || c.dataType === 'json')
          .map((c) => c.name),
      ),
      tenantColumns,
      selfReferences: [...legacy.foreignKeys]
        .filter(([, parent]) => parent === legacy.name)
        .map(([column]) => column),
      defaultedColumns,
    })
  }

  for (const plan of plans.values()) {
    for (const [column, parent] of plan.foreignKeys) {
      if (!plans.has(parent)) {
        problems.push(`${plan.legacy}.${column} references ${parent}, which is not imported`)
      } else if (plans.get(parent)?.idStrategy === 'serial') {
        problems.push(`${plan.legacy}.${column} references serial ids of ${parent}`)
      }
    }
  }

  if (problems.length > 0) {
    throw new Error(`legacy import plan failed:\n  - ${problems.join('\n  - ')}`)
  }

  // Insert order: referenced tables first (self references are handled separately).
  const ordered: TablePlan[] = []
  const done = new Set<string>()
  const visiting = new Set<string>()
  const visit = (plan: TablePlan) => {
    if (done.has(plan.legacy)) return
    if (visiting.has(plan.legacy)) throw new Error(`foreign key cycle at ${plan.legacy}`)
    visiting.add(plan.legacy)
    for (const parent of plan.foreignKeys.values()) {
      if (parent !== plan.legacy) visit(plans.get(parent) as TablePlan)
    }
    visiting.delete(plan.legacy)
    done.add(plan.legacy)
    ordered.push(plan)
  }
  for (const plan of plans.values()) visit(plan)

  return { tables: ordered, skipped }
}

export type LegacyRow = Record<string, unknown>
export type LegacyRows = Map<string, LegacyRow[]>

/** Reads every imported legacy table (call inside one read-only snapshot transaction). */
export const readLegacyRows = async (source: Queryable, plan: ImportPlan): Promise<LegacyRows> => {
  const rows: LegacyRows = new Map()
  for (const table of plan.tables) {
    const result = await source.query<{ row: LegacyRow }>(
      `SELECT to_jsonb(t) AS row FROM ${quote(table.legacy)} t ORDER BY t.id`,
    )
    rows.set(
      table.legacy,
      result.rows.map((r) => r.row),
    )
  }
  return rows
}

/** Ids present per legacy table, to prove that every reference resolves. */
export const legacyIdIndex = (rows: LegacyRows): Map<string, Set<string>> => {
  const index = new Map<string, Set<string>>()
  for (const [table, tableRows] of rows) {
    index.set(table, new Set(tableRows.map((row) => String(row.id))))
  }
  return index
}

type RefContext = {
  plansByLegacy: Map<string, TablePlan>
  ids: Map<string, Set<string>>
  where: string
}

const mapReference = (legacyTable: string, value: unknown, ctx: RefContext): unknown => {
  if (value === null || value === undefined) return null
  const plan = ctx.plansByLegacy.get(legacyTable)
  if (!plan) throw new Error(`${ctx.where}: references ${legacyTable}, which is not imported`)
  const key = String(value)
  if (!ctx.ids.get(legacyTable)?.has(key)) {
    throw new Error(`${ctx.where}: ${legacyTable} ${key} does not exist in the legacy database`)
  }
  return plan.idStrategy === 'uuid' ? legacyUuid(legacyTable, key) : value
}

/** Rewrites `{ relationTo, value }` references (rich text uploads, relationships, links). */
export const rewriteJsonReferences = (value: unknown, ctx: RefContext): unknown => {
  if (Array.isArray(value)) return value.map((item) => rewriteJsonReferences(item, ctx))
  if (value === null || typeof value !== 'object') return value
  const object = value as Record<string, unknown>
  const result: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(object)) {
    result[key] = rewriteJsonReferences(child, ctx)
  }
  if (typeof object.relationTo === 'string' && 'value' in object && object.value !== null) {
    const table = tableForSlug(object.relationTo)
    const ref = object.value
    if (typeof ref === 'object' && ref !== null && 'id' in ref) {
      result.value = {
        ...(result.value as Record<string, unknown>),
        id: mapReference(table, (ref as { id: unknown }).id, ctx),
      }
    } else if (typeof ref === 'number' || typeof ref === 'string') {
      result.value = mapReference(table, ref, ctx)
    }
  }
  return result
}

/** The row as it must look in the target (keys = target columns). */
export const transformRow = (
  table: TablePlan,
  row: LegacyRow,
  eventId: string,
  ctx: Omit<RefContext, 'where'>,
): LegacyRow => {
  const out: LegacyRow = {}
  const where = `${table.legacy} id ${String(row.id)}`
  for (const [column, value] of Object.entries(row)) {
    if (column === 'id') {
      if (table.idStrategy === 'uuid') out.id = legacyUuid(table.legacy, value as number)
      else if (table.idStrategy === 'keep') out.id = value
      continue
    }
    const parent = table.foreignKeys.get(column)
    if (parent) {
      out[column] = mapReference(parent, value, { ...ctx, where: `${where}, ${column}` })
    } else if (table.jsonColumns.has(column)) {
      out[column] = rewriteJsonReferences(value, { ...ctx, where: `${where}, ${column}` })
    } else {
      out[column] = value
    }
  }
  for (const column of table.tenantColumns) out[column] = eventId
  return out
}

const insertRows = async (client: pg.PoolClient, table: TablePlan, rows: LegacyRow[]) => {
  if (rows.length === 0) return 0
  const columns = Object.keys(rows[0])
  const exprs = columns.map((column) => {
    const fallback = table.defaultedColumns.get(column)
    return fallback ? `COALESCE(r.${quote(column)}, ${fallback})` : `r.${quote(column)}`
  })
  const statement = `INSERT INTO ${quote(table.target)} (${columns.map(quote).join(', ')})
    SELECT ${exprs.join(', ')} FROM json_populate_recordset(NULL::${quote(table.target)}, $1::json) AS r`
  let inserted = 0
  for (let i = 0; i < rows.length; i += 500) {
    const result = await client.query(statement, [JSON.stringify(rows.slice(i, i + 500))])
    inserted += result.rowCount ?? 0
  }
  return inserted
}

/** Throws unless every target table (other than payload_migrations) is empty. */
export const assertEmptyTarget = async (db: Queryable, target: Schema) => {
  const nonEmpty: string[] = []
  for (const table of target.keys()) {
    if (table === 'payload_migrations') continue
    const { rows } = await db.query<{ has: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM ${quote(table)}) AS has`,
    )
    if (rows[0].has) nonEmpty.push(table)
  }
  if (nonEmpty.length > 0) {
    throw new Error(
      `target database is not empty (rows in: ${nonEmpty.join(', ')}). The import only runs into a freshly migrated, empty database.`,
    )
  }
}

export const importLegacy = async ({
  source,
  target,
  log = console.log,
}: {
  source: pg.Pool
  target: pg.Pool
  log?: Log
}): Promise<ImportResult> => {
  const sourceClient = await source.connect()
  const targetClient = await target.connect()
  try {
    // Consistent, read-only snapshot of the legacy database.
    await sourceClient.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
    const sourceSchema = await readSchema(sourceClient)
    const targetSchema = await readSchema(targetClient)
    if (!targetSchema.has('events')) {
      throw new Error('target database has no `events` table: run `payload migrate` on it first')
    }
    const plan = buildPlan(sourceSchema, targetSchema)
    const legacyRows = await readLegacyRows(sourceClient, plan)
    const skipped: ImportResult['skipped'] = []
    for (const { table, reason } of plan.skipped) {
      const { rows } = await sourceClient.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM ${quote(table)}`,
      )
      skipped.push({ table, rows: rows[0].n, reason })
    }
    await sourceClient.query('COMMIT')

    for (const name of ['settings', 'seo']) {
      const count = legacyRows.get(name)?.length ?? 0
      if (count > 1) throw new Error(`legacy ${name} has ${count} rows; expected one`)
      if (count === 0) log(`warning: legacy ${name} has no row; the event gets no ${name}`)
    }

    const ctx = {
      plansByLegacy: new Map(plan.tables.map((t) => [t.legacy, t])),
      ids: legacyIdIndex(legacyRows),
    }

    await targetClient.query('BEGIN')
    try {
      await assertEmptyTarget(targetClient, targetSchema)

      const eventId = crypto.randomUUID()
      await targetClient.query(
        `INSERT INTO events (id, name, slug, is_active, locked) VALUES ($1, $2, $3, true, false)`,
        [eventId, FIRST_EVENT.name, FIRST_EVENT.slug],
      )

      const counts: ImportResult['counts'] = {}
      for (const table of plan.tables) {
        const rows = (legacyRows.get(table.legacy) ?? []).map((row) =>
          transformRow(table, row, eventId, ctx),
        )
        const deferred = table.selfReferences
        const firstPass = deferred.length
          ? rows.map((row) => ({ ...row, ...Object.fromEntries(deferred.map((c) => [c, null])) }))
          : rows
        const imported = await insertRows(targetClient, table, firstPass)
        for (const column of deferred) {
          const updates = rows
            .filter((row) => row[column] !== null && row[column] !== undefined)
            .map((row) => ({ id: row.id, [column]: row[column] }))
          if (updates.length === 0) continue
          await targetClient.query(
            `UPDATE ${quote(table.target)} AS t SET ${quote(column)} = r.${quote(column)}
             FROM json_populate_recordset(NULL::${quote(table.target)}, $1::json) AS r
             WHERE t.id = r.id`,
            [JSON.stringify(updates)],
          )
        }
        if (imported !== rows.length) {
          throw new Error(`${table.target}: inserted ${imported} of ${rows.length} rows`)
        }
        if (table.target === 'users') {
          // The legacy app had no roles: every legacy user was a full admin.
          await targetClient.query(`UPDATE users SET role = 'super-admin'`)
        }
        counts[table.target] = { legacy: rows.length, imported }
      }

      await targetClient.query('COMMIT')

      log(`created event "${FIRST_EVENT.name}" (${FIRST_EVENT.slug}) id ${eventId}`)
      log('legacy table -> new table'.padEnd(56) + 'legacy'.padStart(8) + 'imported'.padStart(10))
      for (const table of plan.tables) {
        const count = counts[table.target]
        const label =
          table.legacy === table.target ? table.target : `${table.legacy} -> ${table.target}`
        log(
          label.padEnd(56) + String(count.legacy).padStart(8) + String(count.imported).padStart(10),
        )
      }
      log('skipped legacy tables:')
      for (const s of skipped)
        log(`  ${s.table.padEnd(36)} ${String(s.rows).padStart(6)} rows  (${s.reason})`)

      return { eventId, counts, skipped }
    } catch (error) {
      await targetClient.query('ROLLBACK')
      throw error
    }
  } finally {
    // Ends the snapshot transaction if it is still open (error path).
    await sourceClient.query('ROLLBACK').catch(() => {})
    sourceClient.release()
    targetClient.release()
  }
}
