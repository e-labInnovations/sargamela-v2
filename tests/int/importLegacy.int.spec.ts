// @vitest-environment node
// (jose signs the login JWT; jsdom's Uint8Array is from another realm and breaks it.)
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

import pg from 'pg'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import config from '@/payload.config'
import { getScoreboardData } from '@/endpoints'

import { FIRST_EVENT, importLegacy } from '../../scripts/lib/legacyImport'
import { verifyLegacyImport } from '../../scripts/lib/verifyImport'

const dirname = path.dirname(fileURLToPath(import.meta.url))

const LEGACY_DB = 'sargamela_scratch_legacy_fixture'
const PASSWORD = 'legacy-password-123'
const EMAIL = 'legacy-admin@example.test'

let payload: Payload
let adminPool: pg.Pool
let legacyPool: pg.Pool

const withDatabase = (url: string, name: string): string => {
  const parsed = new URL(url)
  parsed.pathname = `/${name}`
  return parsed.toString()
}

/** Empties the int-test target database (every table except payload_migrations). */
const wipeTarget = async (target: pg.Pool) => {
  const { rows } = await target.query<{ db: string }>('SELECT current_database() AS db')
  if (rows[0].db !== 'sargamela_test' && !rows[0].db.startsWith('sargamela_scratch')) {
    throw new Error(`refusing to wipe "${rows[0].db}"`)
  }
  const { rows: tables } = await target.query<{ t: string }>(
    `SELECT quote_ident(table_name) AS t FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> 'payload_migrations'`,
  )
  await target.query(`TRUNCATE ${tables.map((r) => r.t).join(', ')} CASCADE`)
}

/** Legacy password hash: Payload < 3.7x used pbkdf2-sha256, 25000 iterations, 512 bytes, no prefix. */
const legacyHash = (password: string) => {
  const salt = crypto.randomBytes(32).toString('hex')
  const hash = crypto.pbkdf2Sync(password, salt, 25000, 512, 'sha256').toString('hex')
  return { hash, salt }
}

const seedLegacyFixture = async (legacy: pg.Pool) => {
  const schema = fs.readFileSync(path.resolve(dirname, 'fixtures/legacy-schema.sql'), 'utf8')
  const client = await legacy.connect()
  try {
    await client.query(schema)
  } finally {
    // The dump sets an empty search_path on this connection; never reuse it.
    client.release(true)
  }

  const { hash, salt } = legacyHash(PASSWORD)
  await legacy.query(`
    INSERT INTO media (id, alt, filename, mime_type, filesize, width, height)
      VALUES (7, 'Logo', 'logo.png', 'image/png', 1234, 100, 100);
    INSERT INTO users (id, name, email, hash, salt, login_attempts)
      VALUES (3, 'Legacy Admin', '${EMAIL}', '${hash}', '${salt}', 0);
    INSERT INTO settings (id, fest_name, fest_status, fest_logo_id,
        points_system_first_place_group_item, points_system_first_place_individual_item,
        points_system_second_place_group_item, points_system_second_place_individual_item,
        points_system_third_place_group_item, points_system_third_place_individual_item,
        updated_at, created_at)
      VALUES (1, 'Legacy Fest', 'live', 7, 12, 6, 7, 3, 2, 1, NULL, NULL);
    INSERT INTO settings_grade_system (_order, _parent_id, id, key, grade, group_points, individual_points)
      VALUES (1, 1, 'g1', 'a', 'A', 5, 4), (2, 1, 'g2', 'b', 'B', 3, 2);
    INSERT INTO settings_social_links (_order, _parent_id, id, platform, url)
      VALUES (1, 1, 's1', 'facebook', 'https://facebook.example');
    INSERT INTO seo (id, site_name, site_description, site_url, og_image_id, twitter_card)
      VALUES (1, 'Legacy Site', 'Legacy description', 'https://legacy.example', 7, 'summary');
    INSERT INTO seo_robots ("order", parent_id, value) VALUES (1, 1, 'index'), (2, 1, 'follow');
    INSERT INTO participants (id, name, short_code, active)
      VALUES (11, 'Alpha', 'ALP', true), (12, 'Beta', 'BET', true);
    INSERT INTO competition_categories (id, name, slug, "order") VALUES (5, 'Kids', 'kids', 0);
    INSERT INTO competition_items (id, title, category_id, type, "order", active,
        results_first_id, results_second_id)
      VALUES (21, 'Song', 5, 'group', 0, true, 11, 12);
    INSERT INTO competition_items (id, title, category_id, type, "order", active, results_first_id)
      VALUES (22, 'Speech', 5, 'individual', 1, true, 12);
    INSERT INTO competition_items_grade (_order, _parent_id, id, participant_id, grade)
      VALUES (1, 22, 'gr1', 11, 'a');
  `)
}

describe('legacy import', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    const targetUrl = process.env.DATABASE_URL as string
    adminPool = new pg.Pool({ connectionString: withDatabase(targetUrl, 'postgres'), max: 1 })
    await adminPool.query(`DROP DATABASE IF EXISTS ${LEGACY_DB} WITH (FORCE)`)
    await adminPool.query(`CREATE DATABASE ${LEGACY_DB}`)
    legacyPool = new pg.Pool({ connectionString: withDatabase(targetUrl, LEGACY_DB) })
    await seedLegacyFixture(legacyPool)
    await wipeTarget(payload.db.pool)
  }, 60_000)

  afterAll(async () => {
    await wipeTarget(payload.db.pool)
    await legacyPool?.end()
    await adminPool?.query(`DROP DATABASE IF EXISTS ${LEGACY_DB} WITH (FORCE)`)
    await adminPool?.end()
  })

  it('imports a legacy fixture', async () => {
    const result = await importLegacy({
      source: legacyPool,
      target: payload.db.pool,
      log: () => {},
    })

    expect(result.counts).toMatchObject({
      participants: { legacy: 2, imported: 2 },
      competition_categories: { legacy: 1, imported: 1 },
      competition_items: { legacy: 2, imported: 2 },
      competition_items_grade: { legacy: 1, imported: 1 },
      media: { legacy: 1, imported: 1 },
      users: { legacy: 1, imported: 1 },
      event_settings: { legacy: 1, imported: 1 },
      event_settings_grade_system: { legacy: 2, imported: 2 },
      event_seo: { legacy: 1, imported: 1 },
      event_seo_robots: { legacy: 2, imported: 2 },
    })

    // Event
    const { docs: events } = await payload.find({ collection: 'events', depth: 0 })
    expect(events).toHaveLength(1)
    const [event] = events
    expect(event).toMatchObject({
      id: result.eventId,
      name: FIRST_EVENT.name,
      slug: FIRST_EVENT.slug,
      isActive: true,
      locked: false,
    })
    expect(event.domains ?? []).toEqual([])

    const where = { tenant: { equals: event.id } }
    const count = async (
      collection: 'participants' | 'competitionCategories' | 'competitionItems',
    ) => (await payload.count({ collection, where })).totalDocs
    expect(await count('participants')).toBe(2)
    expect(await count('competitionCategories')).toBe(1)
    expect(await count('competitionItems')).toBe(2)
    expect((await payload.count({ collection: 'media' })).totalDocs).toBe(1)
    expect((await payload.count({ collection: 'users' })).totalDocs).toBe(1)

    // Every imported user is a super admin.
    const { docs: users } = await payload.find({ collection: 'users', depth: 0 })
    expect(users.map((u) => [u.email, u.role])).toEqual([[EMAIL, 'super-admin']])

    // References point at the new participant / category UUIDs.
    const { docs: participants } = await payload.find({
      collection: 'participants',
      where,
      depth: 0,
    })
    const idByName = Object.fromEntries(participants.map((p) => [p.name, p.id]))
    expect(idByName.Alpha).toMatch(/^[0-9a-f-]{36}$/)
    expect(idByName.Beta).toMatch(/^[0-9a-f-]{36}$/)

    const { docs: items } = await payload.find({
      collection: 'competitionItems',
      where,
      depth: 0,
      sort: 'order',
    })
    const [song, speech] = items
    const { docs: categories } = await payload.find({
      collection: 'competitionCategories',
      where,
      depth: 0,
    })
    expect(song.title).toBe('Song')
    expect(song.category).toBe(categories[0].id)
    expect(song.results?.First).toBe(idByName.Alpha)
    expect(song.results?.Second).toBe(idByName.Beta)
    expect(song.results?.Third ?? null).toBeNull()
    expect(speech.results?.First).toBe(idByName.Beta)
    expect(speech.grade).toEqual([
      expect.objectContaining({ participant: idByName.Alpha, grade: 'a' }),
    ])

    // Settings and SEO came from the legacy globals.
    const { docs: settingsDocs } = await payload.find({
      collection: 'eventSettings',
      where,
      depth: 0,
    })
    expect(settingsDocs).toHaveLength(1)
    const settings = settingsDocs[0]
    expect(settings.festName).toBe('Legacy Fest')
    expect(settings.festStatus).toBe('live')
    expect(
      settings.gradeSystem?.map(({ key, grade, groupPoints, individualPoints }) => ({
        key,
        grade,
        groupPoints,
        individualPoints,
      })),
    ).toEqual([
      { key: 'a', grade: 'A', groupPoints: 5, individualPoints: 4 },
      { key: 'b', grade: 'B', groupPoints: 3, individualPoints: 2 },
    ])
    expect(settings.pointsSystem).toMatchObject({
      firstPlace: { groupItem: 12, individualItem: 6 },
      secondPlace: { groupItem: 7, individualItem: 3 },
      thirdPlace: { groupItem: 2, individualItem: 1 },
    })
    const { docs: media } = await payload.find({ collection: 'media', depth: 0 })
    expect(media[0].filename).toBe('logo.png')
    expect(settings.festLogo).toBe(media[0].id)

    const { docs: seoDocs } = await payload.find({ collection: 'eventSeo', where, depth: 0 })
    expect(seoDocs).toHaveLength(1)
    expect(seoDocs[0]).toMatchObject({
      siteName: 'Legacy Site',
      ogImage: media[0].id,
      twitterCard: 'summary',
      robots: ['index', 'follow'],
    })

    // Scores: Alpha = first in a group item (12) + grade A individual (4); Beta = 7 + 6.
    const scoreboard = await getScoreboardData(payload, event.id)
    const scores = Object.fromEntries(scoreboard.participants.map((p) => [p.name, p.score]))
    expect(scores).toEqual({ Alpha: 16, Beta: 13 })
  })

  // Runs before the login test: a login upgrades the legacy password hash, so `users` no longer
  // equals the legacy row (verify is the gate before the switch, when nobody has logged in yet).
  it('verify reports no mismatches', async () => {
    const report = await verifyLegacyImport({
      source: legacyPool,
      target: payload.db.pool,
      payload,
      log: () => {},
    })
    expect(report.failures).toEqual([])
    expect(report.checks).toBeGreaterThan(10)
  })

  it('verify fails when a user is not a super admin or the user count differs', async () => {
    await payload.db.pool.query(`UPDATE users SET role = 'event-admin' WHERE email = $1`, [EMAIL])
    const { rows } = await payload.db.pool.query<{ id: string }>(
      `INSERT INTO users (id, email, role) VALUES (gen_random_uuid(), 'extra@example.test', 'super-admin')
       RETURNING id`,
    )
    try {
      const report = await verifyLegacyImport({
        source: legacyPool,
        target: payload.db.pool,
        payload,
        log: () => {},
      })
      expect(report.failures).toContain(`users: 1 not super-admin (${EMAIL})`)
      expect(report.failures).toContain('users: 2 users, legacy has 1')
    } finally {
      await payload.db.pool.query('DELETE FROM users WHERE id = $1', [rows[0].id])
      await payload.db.pool.query(`UPDATE users SET role = 'super-admin' WHERE email = $1`, [EMAIL])
    }
  })

  it('a legacy user can log in with the legacy password', async () => {
    const login = await payload.login({
      collection: 'users',
      data: { email: EMAIL, password: PASSWORD },
    })
    expect(login.token).toBeTruthy()
    expect(login.user?.email).toBe(EMAIL)
  })

  it('verify fails when a result was changed after import', async () => {
    const { docs } = await payload.find({
      collection: 'competitionItems',
      where: { title: { equals: 'Speech' } },
      depth: 0,
    })
    await payload.db.pool.query(
      'UPDATE competition_items SET results_first_id = NULL WHERE id = $1',
      [docs[0].id],
    )
    const report = await verifyLegacyImport({
      source: legacyPool,
      target: payload.db.pool,
      payload,
      log: () => {},
    })
    expect(report.failures.length).toBeGreaterThan(0)
    expect(report.failures.join('\n')).toMatch(/competition_items/)
    expect(report.failures.join('\n')).toMatch(/scoreboard/)
  })

  it('verify fails when the legacy settings and participants tables are empty', async () => {
    const emptyDb = 'sargamela_scratch_legacy_empty'
    await adminPool.query(`DROP DATABASE IF EXISTS ${emptyDb} WITH (FORCE)`)
    await adminPool.query(`CREATE DATABASE ${emptyDb}`)
    const emptyLegacy = new pg.Pool({
      connectionString: withDatabase(String(process.env.DATABASE_URL), emptyDb),
    })
    try {
      const schema = fs.readFileSync(path.resolve(dirname, 'fixtures/legacy-schema.sql'), 'utf8')
      const client = await emptyLegacy.connect()
      try {
        await client.query(schema)
      } finally {
        client.release(true)
      }
      const report = await verifyLegacyImport({
        source: emptyLegacy,
        target: payload.db.pool,
        payload,
        log: () => {},
      })
      expect(report.failures).toContain('legacy settings has 0 rows')
      expect(report.failures).toContain('legacy participants has 0 rows')
    } finally {
      await emptyLegacy.end()
      await adminPool.query(`DROP DATABASE IF EXISTS ${emptyDb} WITH (FORCE)`)
    }
  })

  it('refuses a non-empty target and changes nothing', async () => {
    const before = (await payload.count({ collection: 'participants' })).totalDocs
    await expect(
      importLegacy({ source: legacyPool, target: payload.db.pool, log: () => {} }),
    ).rejects.toThrow(/not empty/)
    expect((await payload.count({ collection: 'participants' })).totalDocs).toBe(before)
    expect((await payload.count({ collection: 'events' })).totalDocs).toBe(1)
  })

  it('rolls back every write when one insert fails', async () => {
    await wipeTarget(payload.db.pool)
    // Make the second competition item fail, after events, media, users, participants and
    // categories have already been written in the same transaction.
    await payload.db.pool.query(
      `ALTER TABLE competition_items ADD CONSTRAINT test_reject_speech CHECK (title <> 'Speech')`,
    )
    try {
      await expect(
        importLegacy({ source: legacyPool, target: payload.db.pool, log: () => {} }),
      ).rejects.toThrow(/test_reject_speech/)
    } finally {
      await payload.db.pool.query(
        'ALTER TABLE competition_items DROP CONSTRAINT test_reject_speech',
      )
    }
    const { rows } = await payload.db.pool.query<{ n: number }>(
      `SELECT (SELECT count(*) FROM events) + (SELECT count(*) FROM media)
            + (SELECT count(*) FROM users) + (SELECT count(*) FROM participants)
            + (SELECT count(*) FROM competition_categories)
            + (SELECT count(*) FROM competition_items) AS n`,
    )
    expect(Number(rows[0].n)).toBe(0)
  })

  it('stops before writing when the legacy database has an unknown table', async () => {
    await legacyPool.query('CREATE TABLE surprise_table (id serial PRIMARY KEY)')
    try {
      await expect(
        importLegacy({ source: legacyPool, target: payload.db.pool, log: () => {} }),
      ).rejects.toThrow(/surprise_table/)
    } finally {
      await legacyPool.query('DROP TABLE surprise_table')
    }
    expect((await payload.count({ collection: 'events' })).totalDocs).toBe(0)
  })
})
