/**
 * Compares the legacy database with the new one after `importLegacy`:
 * 1. the event exists (active, unlocked, no domains) and is the only one; every user is a
 *    super admin and the user count equals the legacy one;
 * 2. per-table row counts are equal;
 * 3. every imported row equals its legacy row with ids mapped (all columns, incl. settings);
 * 4. every relationship resolves (FK columns and rich text references);
 * 5. the app's event settings equal the legacy settings global;
 * 6. the app's scoreboards (`getScoreboardData`, `getDetailedScoreboardData`) equal a
 *    computation made directly from the legacy tables with the legacy points/grade settings.
 */
import type pg from 'pg'
import type { Payload } from 'payload'

import { getDetailedScoreboardData, getScoreboardData } from '@/endpoints'
import { getEventSettings } from '@/utilities/events/getEventSettings'

import {
  FIRST_EVENT,
  buildPlan,
  legacyIdIndex,
  legacyUuid,
  readLegacyRows,
  readSchema,
  tableForSlug,
  transformRow,
  type Log,
  type LegacyRow,
} from './legacyImport'

export type VerifyReport = { checks: number; failures: string[] }

const quote = (identifier: string) => `"${identifier.replace(/"/g, '""')}"`

const isTimestamp = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)

const sameValue = (a: unknown, b: unknown): boolean => {
  if (isTimestamp(a) && isTimestamp(b)) return Date.parse(a) === Date.parse(b)
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))
}

/** JSON with object keys sorted, so key order never causes a mismatch. */
const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical)
  if (value === null || typeof value !== 'object') return value ?? null
  return Object.fromEntries(
    Object.keys(value as object)
      .sort()
      .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
  )
}

type Points = { group: number; individual: number }
type GradeConfig = { key: string; label: string; groupPoints: number; individualPoints: number }

/** The legacy settings global, read straight from the legacy tables. */
const readLegacySettings = async (source: pg.Pool) => {
  const { rows } = await source.query<Record<string, number | null>>(
    `SELECT points_system_first_place_group_item::float8 AS fg,
            points_system_first_place_individual_item::float8 AS fi,
            points_system_second_place_group_item::float8 AS sg,
            points_system_second_place_individual_item::float8 AS si,
            points_system_third_place_group_item::float8 AS tg,
            points_system_third_place_individual_item::float8 AS ti,
            id
     FROM settings LIMIT 1`,
  )
  const s = rows[0] ?? {}
  // Same fallbacks as the legacy endpoint (`value || default`).
  const points = {
    first: { group: s.fg || 10, individual: s.fi || 5 },
    second: { group: s.sg || 5, individual: s.si || 2 },
    third: { group: s.tg || 1, individual: s.ti || 1 },
  }
  const { rows: grades } = rows[0]
    ? await source.query<{ key: string; grade: string; gp: number | null; ip: number | null }>(
        `SELECT key, grade, group_points::float8 AS gp, individual_points::float8 AS ip
         FROM settings_grade_system WHERE _parent_id = $1 ORDER BY _order`,
        [rows[0].id],
      )
    : { rows: [] }
  const gradesConfig: GradeConfig[] = grades.map((g) => ({
    key: g.key,
    label: g.grade,
    groupPoints: g.gp || 0,
    individualPoints: g.ip || 0,
  }))
  return { points, gradesConfig, rawGrades: grades, raw: s }
}

type LegacyItem = {
  id: number
  title: string
  type: 'group' | 'individual'
  category_id: number
  first: number | null
  second: number | null
  third: number | null
}

/** Port of the legacy `/api/fest/scoreboard` and `/api/fest/detailed-scoreboard` maths. */
const legacyScoreboards = async (source: pg.Pool) => {
  const { points, gradesConfig } = await readLegacySettings(source)
  const { rows: participants } = await source.query<{ id: number; name: string }>(
    'SELECT id, name FROM participants WHERE active = true',
  )
  const { rows: items } = await source.query<LegacyItem>(
    `SELECT id, title, type::text AS type, category_id, results_first_id AS first,
            results_second_id AS second, results_third_id AS third
     FROM competition_items WHERE active = true`,
  )
  const { rows: gradeRows } = await source.query<{
    item: number
    participant: number
    grade: string
  }>(
    'SELECT _parent_id AS item, participant_id AS participant, grade FROM competition_items_grade ORDER BY _parent_id, _order',
  )
  const { rows: categories } = await source.query<{ id: number; name: string }>(
    'SELECT id, name FROM competition_categories',
  )
  const gradesByItem = new Map<number, { participant: number; grade: string }[]>()
  for (const g of gradeRows) {
    gradesByItem.set(g.item, [...(gradesByItem.get(g.item) ?? []), g])
  }
  const placePoints = (place: Points, type: LegacyItem['type']) =>
    type === 'group' ? place.group : place.individual
  const gradePoints = (key: string, type: LegacyItem['type']) => {
    const config = gradesConfig.find((g) => g.key === key)
    if (!config) return null
    return type === 'group' ? config.groupPoints : config.individualPoints
  }

  const scoreboard = participants.map((p) => {
    let score = 0
    let first = 0
    let second = 0
    let third = 0
    let totalGradePoints = 0
    for (const item of items) {
      if (item.first === p.id) {
        first++
        score += placePoints(points.first, item.type)
      }
      if (item.second === p.id) {
        second++
        score += placePoints(points.second, item.type)
      }
      if (item.third === p.id) {
        third++
        score += placePoints(points.third, item.type)
      }
      for (const g of gradesByItem.get(item.id) ?? []) {
        if (g.participant !== p.id) continue
        const gp = gradePoints(g.grade, item.type)
        if (gp !== null) totalGradePoints += gp
      }
    }
    score += totalGradePoints
    return { id: p.id, name: p.name, score, first, second, third, totalGradePoints }
  })

  // Pivot per category: one row per participant, one value per item (place OR, else-if).
  const detailed = categories.map((category) => {
    const categoryItems = items.filter((item) => item.category_id === category.id)
    const rows = participants.map((p) => {
      const cells = categoryItems.map((item) => {
        let value = 0
        if (item.first === p.id) value = placePoints(points.first, item.type)
        else if (item.second === p.id) value = placePoints(points.second, item.type)
        else if (item.third === p.id) value = placePoints(points.third, item.type)
        for (const g of gradesByItem.get(item.id) ?? []) {
          if (g.participant !== p.id) continue
          value += gradePoints(g.grade, item.type) ?? 0
        }
        return { header: item.title, value }
      })
      return { name: p.name, cells, total: cells.reduce((sum, c) => sum + c.value, 0) }
    })
    return { title: category.name, rows }
  })

  return { scoreboard, detailed }
}

/** Order-insensitive fingerprint of a pivot table (ties and equal `order` values may reorder). */
const pivotKey = (table: {
  title: string
  rows: { name: string; total: number; cells: { header: string; value: number }[] }[]
}) =>
  `${table.title} | ${table.rows
    .map(
      (r) =>
        `${r.name}=${r.total}[${r.cells
          .map((c) => `${c.header}:${c.value}`)
          .sort()
          .join(',')}]`,
    )
    .sort()
    .join('; ')}`

export const verifyLegacyImport = async ({
  source,
  target,
  payload,
  log = console.log,
}: {
  source: pg.Pool
  target: pg.Pool
  payload: Payload
  log?: Log
}): Promise<VerifyReport> => {
  const failures: string[] = []
  let checks = 0
  const check = (ok: boolean, message: string) => {
    checks++
    if (!ok) {
      failures.push(message)
      log(`FAIL ${message}`)
    }
  }

  const sourceSchema = await readSchema(source)
  const targetSchema = await readSchema(target)
  const plan = buildPlan(sourceSchema, targetSchema)

  // 1. Event
  const { rows: events } = await target.query<{
    id: string
    name: string
    slug: string
    is_active: boolean
    locked: boolean
  }>('SELECT id, name, slug, is_active, locked FROM events')
  check(events.length === 1, `events: expected exactly 1 event, found ${events.length}`)
  const event = events.find((e) => e.slug === FIRST_EVENT.slug)
  if (!event) {
    failures.push(`events: no event with slug ${FIRST_EVENT.slug}`)
    return { checks, failures }
  }
  check(event.name === FIRST_EVENT.name, `events: name is "${event.name}"`)
  check(event.is_active === true, 'events: event is not active')
  check(event.locked === false, 'events: event is locked')
  const { rows: domains } = await target.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM events_domains',
  )
  check(domains[0].n === 0, `events: expected no domains, found ${domains[0].n}`)
  const eventId = event.id

  // Users: same count as legacy, all super admins.
  const { rows: legacyUsers } = await source.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM users',
  )
  const { rows: users } = await target.query<{ email: string; role: string | null }>(
    'SELECT email, role::text AS role FROM users ORDER BY email',
  )
  check(
    users.length === legacyUsers[0].n,
    `users: ${users.length} users, legacy has ${legacyUsers[0].n}`,
  )
  const notSuperAdmins = users.filter((u) => u.role !== 'super-admin')
  check(
    notSuperAdmins.length === 0,
    `users: ${notSuperAdmins.length} not super-admin (${notSuperAdmins.map((u) => u.email).join(', ')})`,
  )

  // 2 + 3. Counts and row-by-row equality
  const legacyRows = await readLegacyRows(source, plan)
  const ctx = {
    plansByLegacy: new Map(plan.tables.map((t) => [t.legacy, t])),
    ids: legacyIdIndex(legacyRows),
  }
  log('table'.padEnd(40) + 'legacy'.padStart(8) + 'new'.padStart(8))
  for (const table of plan.tables) {
    const legacy = legacyRows.get(table.legacy) ?? []
    const { rows: actualRows } = await target.query<{ row: LegacyRow }>(
      `SELECT to_jsonb(t) AS row FROM ${quote(table.target)} t`,
    )
    const actual = actualRows.map((r) => r.row)
    log(
      table.target.padEnd(40) +
        String(legacy.length).padStart(8) +
        String(actual.length).padStart(8),
    )
    check(
      legacy.length === actual.length,
      `${table.target}: ${actual.length} rows, legacy ${table.legacy} has ${legacy.length}`,
    )

    const expected = legacy.map((row) => transformRow(table, row, eventId, ctx))
    const compareRow = (want: LegacyRow, got: LegacyRow | undefined, label: string) => {
      if (!got) {
        check(false, `${table.target}: ${label} missing`)
        return
      }
      const bad = Object.keys(want).filter((column) => {
        // Legacy NULL into a NOT NULL column got the column default (legacy global timestamps).
        if (want[column] === null && table.defaultedColumns.has(column)) return false
        return !sameValue(want[column], got[column])
      })
      check(
        bad.length === 0,
        `${table.target}: ${label} differs in ${bad
          .map((c) => `${c} (legacy ${JSON.stringify(want[c])}, new ${JSON.stringify(got[c])})`)
          .join(', ')}`,
      )
    }

    if (table.idStrategy === 'serial') {
      // Ids are renumbered: compare the rows as multisets, without ids.
      // Only the legacy columns count (the target may have extra nullable columns).
      const columns = Object.keys(expected[0] ?? {}).filter((column) => column !== 'id')
      const strip = (row: LegacyRow) =>
        JSON.stringify(canonical(Object.fromEntries(columns.map((c) => [c, row[c] ?? null]))))
      const want = expected.map(strip).sort()
      const got = actual.map(strip).sort()
      check(
        JSON.stringify(want) === JSON.stringify(got),
        `${table.target}: rows differ from legacy ${table.legacy}`,
      )
    } else {
      const byId = new Map(actual.map((row) => [String(row.id), row]))
      for (const want of expected)
        compareRow(want, byId.get(String(want.id)), `row ${String(want.id)}`)
    }
  }

  // 4. Relationships resolve
  for (const table of plan.tables) {
    const targetTable = targetSchema.get(table.target)
    for (const [column, parent] of targetTable?.foreignKeys ?? []) {
      const { rows } = await target.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM ${quote(table.target)} c
         WHERE c.${quote(column)} IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM ${quote(parent)} p WHERE p.id = c.${quote(column)})`,
      )
      check(
        rows[0].n === 0,
        `${table.target}.${column}: ${rows[0].n} rows point at a missing ${parent}`,
      )
    }
    for (const column of table.jsonColumns) {
      const { rows } = await target.query<{ value: unknown }>(
        `SELECT ${quote(column)} AS value FROM ${quote(table.target)} WHERE ${quote(column)} IS NOT NULL`,
      )
      const refs: { table: string; id: string }[] = []
      const walk = (value: unknown) => {
        if (Array.isArray(value)) return value.forEach(walk)
        if (value === null || typeof value !== 'object') return
        const object = value as Record<string, unknown>
        Object.values(object).forEach(walk)
        if (
          typeof object.relationTo === 'string' &&
          object.value !== null &&
          object.value !== undefined
        ) {
          const ref = object.value
          const id = typeof ref === 'object' ? (ref as { id?: unknown }).id : ref
          refs.push({ table: tableForSlug(object.relationTo), id: String(id) })
        }
      }
      rows.forEach((r) => walk(r.value))
      for (const ref of refs) {
        const { rows: found } = await target.query(
          `SELECT 1 FROM ${quote(ref.table)} WHERE id::text = $1`,
          [ref.id],
        )
        check(
          found.length === 1,
          `${table.target}.${column}: rich text points at missing ${ref.table} ${ref.id}`,
        )
      }
    }
  }

  // 5. Settings as the app reads them. An empty legacy settings/participants table means the
  // wrong source database (or an incomplete dump): fail instead of skipping the comparisons.
  check(Boolean(legacyRows.get('settings')?.length), 'legacy settings has 0 rows')
  check(Boolean(legacyRows.get('participants')?.length), 'legacy participants has 0 rows')
  const legacySettings = await readLegacySettings(source)
  if (legacyRows.get('settings')?.length) {
    const settings = await getEventSettings(payload, eventId)
    const ps = settings.pointsSystem ?? {}
    const appPoints = {
      first: { group: ps.firstPlace?.groupItem, individual: ps.firstPlace?.individualItem },
      second: { group: ps.secondPlace?.groupItem, individual: ps.secondPlace?.individualItem },
      third: { group: ps.thirdPlace?.groupItem, individual: ps.thirdPlace?.individualItem },
    }
    const raw = legacySettings.raw
    const legacyPoints = {
      first: { group: raw.fg, individual: raw.fi },
      second: { group: raw.sg, individual: raw.si },
      third: { group: raw.tg, individual: raw.ti },
    }
    check(
      sameValue(appPoints, legacyPoints),
      `eventSettings: points system ${JSON.stringify(appPoints)} != legacy ${JSON.stringify(legacyPoints)}`,
    )
    const appGrades = (settings.gradeSystem ?? []).map((g) => ({
      key: g.key,
      grade: g.grade,
      gp: g.groupPoints ?? null,
      ip: g.individualPoints ?? null,
    }))
    check(
      sameValue(appGrades, legacySettings.rawGrades),
      `eventSettings: grade system ${JSON.stringify(appGrades)} != legacy ${JSON.stringify(legacySettings.rawGrades)}`,
    )
  }

  // 6. Scoreboards
  if (legacyRows.get('settings')?.length) {
    const legacy = await legacyScoreboards(source)
    const current = await getScoreboardData(payload, eventId)
    const currentById = new Map(current.participants.map((p) => [p.id, p]))
    check(
      current.participants.length === legacy.scoreboard.length,
      `scoreboard: ${current.participants.length} participants, legacy ${legacy.scoreboard.length}`,
    )
    log('scoreboard (legacy -> new):')
    for (const want of legacy.scoreboard) {
      const got = currentById.get(legacyUuid('participants', want.id))
      const gotSummary = got && {
        name: got.name,
        score: got.score,
        first: got.breakdown.first,
        second: got.breakdown.second,
        third: got.breakdown.third,
        totalGradePoints: (got.breakdown as { totalGradePoints?: number }).totalGradePoints,
      }
      const { id: _id, ...wantSummary } = want
      log(
        `  ${want.name.padEnd(24)} ${String(want.score).padStart(5)} -> ${String(got?.score ?? 'missing').padStart(5)}`,
      )
      check(
        sameValue(wantSummary, gotSummary),
        `scoreboard: participant ${want.id} (${want.name}) legacy ${JSON.stringify(wantSummary)} != new ${JSON.stringify(gotSummary)}`,
      )
    }

    const detailed = await getDetailedScoreboardData(payload, eventId)
    const want = legacy.detailed.map(pivotKey).sort()
    const got = detailed
      .map((table) =>
        pivotKey({
          title: table.title,
          rows: table.rows.map((row) => ({
            name: row.category,
            total: row.total,
            cells: row.values.map((value, i) => ({ header: table.headers[i], value })),
          })),
        }),
      )
      .sort()
    check(
      want.length === got.length,
      `detailed scoreboard: ${got.length} categories, legacy ${want.length}`,
    )
    want.forEach((key, i) =>
      check(
        key === got[i],
        `detailed scoreboard differs:\n    legacy ${key}\n    new    ${got[i]}`,
      ),
    )
  }

  log(
    failures.length === 0
      ? `verify: OK (${checks} checks)`
      : `verify: ${failures.length} FAILED of ${checks} checks`,
  )
  return { checks, failures }
}
