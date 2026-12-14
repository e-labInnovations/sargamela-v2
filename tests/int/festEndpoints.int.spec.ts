// @vitest-environment node
// jose (JWT signing) rejects jsdom's Uint8Array realm, so this file runs in plain node.
import {
  getPayload,
  Payload,
  type PayloadRequest,
  type RequiredDataFromCollectionSlug,
} from 'payload'
import { sql } from '@payloadcms/db-postgres/drizzle'
import config from '@/payload.config'
import type { EventSetting } from '@/payload-types'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import endpoints, { getDetailedScoreboardData, getFullData, getScoreboardData } from '@/endpoints'
import { getCurrentEvent } from '@/utilities/events/getCurrentEvent'
import { calculateParticipantPoints as calculateParticipantPointsBreakdownFull } from '@/utilities/calculatePoints'
import { calculateParticipantPoints } from '@/utilities/calculateParticipantPoints'
import { calculateParticipantPointsBreakdown } from '@/utilities/calculateParticipantPointsBreakdown'

import { createTestEvent, deleteTestEvent, seedEventData, uniqueSlug } from './helpers/events'
import { createTestUser, deleteTestUser } from './helpers/users'

let payload: Payload
const createdEventIds: string[] = []

const pointsSettings = (festName: string, tenant: string, first: number, third: number) =>
  ({
    festName,
    tenant,
    pointsSystem: {
      firstPlace: { groupItem: first, individualItem: first },
      secondPlace: { groupItem: 5, individualItem: 2 },
      thirdPlace: { groupItem: third, individualItem: third },
    },
    gradeSystem: [{ key: 'a', grade: 'A', groupPoints: 3, individualPoints: 3 }],
  }) as Partial<EventSetting> as RequiredDataFromCollectionSlug<'eventSettings'>

describe('fest endpoints never mix events', () => {
  let a: { id: string }
  let b: { id: string }
  let aParticipantId: string
  let bParticipantId: string

  beforeAll(async () => {
    payload = await getPayload({ config: await config })

    a = await createTestEvent(payload, { slug: uniqueSlug('fest-a') })
    createdEventIds.push(a.id)
    b = await createTestEvent(payload, { slug: uniqueSlug('fest-b') })
    createdEventIds.push(b.id)

    await payload.create({ collection: 'eventSettings', data: pointsSettings('A', a.id, 10, 1) })
    await payload.create({ collection: 'eventSettings', data: pointsSettings('B', b.id, 7, 2) })

    const seed = { participants: ['Madrasa One'], categories: ['Junior'] }
    const seededA = await seedEventData(payload, a.id, {
      ...seed,
      items: [{ title: 'Song', category: 'Junior', type: 'group' }],
    })
    const seededB = await seedEventData(payload, b.id, {
      ...seed,
      items: [{ title: 'Song', category: 'Junior', type: 'group' }],
    })
    aParticipantId = seededA.participants[0].id
    bParticipantId = seededB.participants[0].id

    await payload.update({
      collection: 'competitionItems',
      id: seededA.items[0].id,
      data: {
        results: { First: aParticipantId },
        grade: [{ participant: aParticipantId, grade: 'a' }],
      },
    })
  })

  afterAll(async () => {
    for (const id of createdEventIds) {
      await deleteTestEvent(payload, id)
    }
  })

  it('scoreboard only contains the requested event and its own points', async () => {
    const board = await getScoreboardData(payload, b.id)
    expect(board.participants.map((p) => p.id)).toEqual([bParticipantId])
    expect(board.participants.every((p) => p.score === 0)).toBe(true)
    expect(board.pointsSystem.firstPlace.group).toBe(7)

    const boardA = await getScoreboardData(payload, a.id)
    expect(boardA.participants.map((p) => p.id)).toEqual([aParticipantId])
    // first place (10) + grade a (3), both only defined in A's settings
    expect(boardA.participants[0].score).toBe(13)
  })

  it('detailed scoreboard only contains the requested event', async () => {
    const tables = await getDetailedScoreboardData(payload, a.id)
    expect(tables).toHaveLength(1)
    expect(tables[0].headers).toEqual(['Song'])
    expect(tables[0].rows).toHaveLength(1)
  })

  it('detailed scoreboard marks first places, whatever the points add up to', async () => {
    // A: first place (10) + grade a (3) = 13, which matches no first-place value
    const [tableA] = await getDetailedScoreboardData(payload, a.id)
    expect(tableA.rows[0].values).toEqual([13])
    expect(tableA.rows[0].firsts).toEqual([true])

    // B: no results, so no first place even though the cell is empty
    const [tableB] = await getDetailedScoreboardData(payload, b.id)
    expect(tableB.rows[0].firsts).toEqual([false])
  })

  it('full data is scoped to the event, including settings', async () => {
    const full = await getFullData(payload, b.id)
    expect(full.settings.festName).toBe('B')
    expect(full.competitionItems).toHaveLength(1)
    expect(full.participants.map((p) => p.id)).toEqual([bParticipantId])
  })

  it('participant points use the participant event settings', async () => {
    // positions only: group first place = 10 in A's settings (B uses 7)
    expect(await calculateParticipantPoints(payload, aParticipantId)).toBe(10)
    expect((await calculateParticipantPointsBreakdown(payload, aParticipantId)).total).toBe(10)
    // with grades: 10 + 3
    expect(
      (await calculateParticipantPointsBreakdownFull(payload, aParticipantId)).totalPoints,
    ).toBe(13)
    expect(
      (await calculateParticipantPointsBreakdownFull(payload, bParticipantId)).totalPoints,
    ).toBe(0)
  })
  it('ignores items of other events that reference this event participant', async () => {
    const seededB = await seedEventData(payload, b.id, {
      participants: [],
      categories: [],
      items: [],
    })
    expect(seededB.items).toHaveLength(0)
    const { docs: bCategories } = await payload.find({
      collection: 'competitionCategories',
      where: { tenant: { equals: b.id } },
      limit: 1,
    })
    // Cross-tenant reference: B's item names A's participant as winner and graded participant.
    const leaky = await payload.create({
      collection: 'competitionItems',
      data: {
        title: 'Leaky Song',
        category: bCategories[0].id,
        type: 'group',
        order: 1,
        tenant: b.id,
      },
    })
    // Field validation rejects cross-tenant references, so write them through the db adapter.
    await payload.db.drizzle.execute(
      sql`update competition_items set results_first_id = ${aParticipantId} where id = ${leaky.id}`,
    )
    await payload.db.drizzle.execute(
      sql`insert into competition_items_grade (_order, _parent_id, id, participant_id, grade)
          values (1, ${leaky.id}, ${`leak-${leaky.id}`}, ${aParticipantId}, 'a')`,
    )

    try {
      expect(await calculateParticipantPoints(payload, aParticipantId)).toBe(10)
      expect((await calculateParticipantPointsBreakdown(payload, aParticipantId)).total).toBe(10)
      expect(
        (await calculateParticipantPointsBreakdownFull(payload, aParticipantId)).totalPoints,
      ).toBe(13)
    } finally {
      // the raw cross-tenant grade row would block deleting participant A during cleanup
      await payload.delete({ collection: 'competitionItems', id: leaky.id })
    }
  })
})

describe('fest endpoint handlers', () => {
  const activeBefore: string[] = []
  const ids: string[] = []

  const call = async (path: string, headers = new Headers()) => {
    const endpoint = endpoints.find((e) => e.path === path)!
    return endpoint.handler({ payload, headers } as unknown as PayloadRequest)
  }

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    const { docs } = await payload.find({
      collection: 'events',
      where: { isActive: { equals: true } },
      pagination: false,
    })
    for (const event of docs) {
      activeBefore.push(event.id)
      await payload.update({ collection: 'events', id: event.id, data: { isActive: false } })
    }
  })

  afterAll(async () => {
    for (const id of ids) await deleteTestEvent(payload, id)
    for (const id of activeBefore) {
      await payload.update({ collection: 'events', id, data: { isActive: true } })
    }
  })

  it('404 no-event when no event is active and no host matches', async () => {
    const res = await call('/fest/scoreboard')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'no-event' })
  })

  it('404 no-event-settings for an active event without settings', async () => {
    const event = await createTestEvent(payload, {
      slug: uniqueSlug('h-nosettings'),
      isActive: true,
    })
    ids.push(event.id)
    for (const path of ['/fest/scoreboard', '/fest/detailed', '/fest/detailed-scoreboard']) {
      const res = await call(path)
      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'no-event-settings' })
    }
    await payload.update({ collection: 'events', id: event.id, data: { isActive: false } })
  })

  it('200 with the active event data only', async () => {
    const event = await createTestEvent(payload, { slug: uniqueSlug('h-ok'), isActive: true })
    ids.push(event.id)
    await payload.create({ collection: 'eventSettings', data: pointsSettings('H', event.id, 9, 1) })
    const other = await createTestEvent(payload, { slug: uniqueSlug('h-other') })
    ids.push(other.id)
    await seedEventData(payload, other.id, { participants: ['Other'], categories: [], items: [] })
    const seeded = await seedEventData(payload, event.id, {
      participants: ['Mine'],
      categories: [],
      items: [],
    })

    const res = await call('/fest/scoreboard')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.participants.map((p: { id: string }) => p.id)).toEqual([seeded.participants[0].id])
    expect(body.pointsSystem.firstPlace.group).toBe(9)

    const full = await (await call('/fest/detailed')).json()
    expect(full.settings.festName).toBe('H')
    await payload.update({ collection: 'events', id: event.id, data: { isActive: false } })
  })
  it('output is identical for an event admin of another event and an anonymous visitor', async () => {
    const shown = await createTestEvent(payload, { slug: uniqueSlug('h-role'), isActive: true })
    ids.push(shown.id)
    const mine = await createTestEvent(payload, { slug: uniqueSlug('h-role-mine') })
    ids.push(mine.id)
    await payload.create({ collection: 'eventSettings', data: pointsSettings('R', shown.id, 5, 1) })
    await seedEventData(payload, shown.id, { participants: ['Shown'], categories: [], items: [] })
    const email = `${uniqueSlug('ea')}@example.test`
    // Created first: the very first user on an empty collection is forced to super admin.
    const shield = await createTestUser(payload, { role: 'super-admin' })
    const user = await createTestUser(payload, { role: 'event-admin', events: [mine.id], email })
    try {
      const { token } = await payload.login({
        collection: 'users',
        data: { email, password: 'test-password-123' },
      })
      const withToken = new Headers({ authorization: `JWT ${token}` })
      for (const path of ['/fest/scoreboard', '/fest/detailed', '/fest/detailed-scoreboard']) {
        const anon = await call(path)
        const admin = await call(path, withToken)
        expect(admin.status).toBe(anon.status)
        // `lastUpdated` is the response time, so it differs between any two calls.
        const body = async (res: Response) => ({ ...(await res.json()), lastUpdated: undefined })
        expect(await body(admin)).toEqual(await body(anon))
      }
    } finally {
      await deleteTestUser(payload, user.id)
      await deleteTestUser(payload, shield.id).catch(() => undefined)
      await payload.update({ collection: 'events', id: shown.id, data: { isActive: false } })
    }
  })

  it('a published page of the shown event is found for an event-admin session', async () => {
    const shown = await createTestEvent(payload, { slug: uniqueSlug('h-page'), isActive: true })
    ids.push(shown.id)
    const pageSlug = uniqueSlug('pg')
    await payload.create({
      collection: 'pages',
      context: { disableRevalidate: true },
      data: {
        title: 'P',
        slug: pageSlug,
        tenant: shown.id,
        layout: [{ blockType: 'content', columns: [] }],
        _status: 'published',
      } as never,
    })
    const email = `${uniqueSlug('ea')}@example.test`
    const shield = await createTestUser(payload, { role: 'super-admin' })
    const user = await createTestUser(payload, { role: 'event-admin', events: [], email })
    try {
      const { token } = await payload.login({
        collection: 'users',
        data: { email, password: 'test-password-123' },
      })
      const current = await getCurrentEvent({
        payload,
        headers: new Headers({ authorization: `JWT ${token}` }),
      })
      expect(current?.id).toBe(shown.id)
      // Same query the page route runs for a visitor (no draft mode, no user).
      const result = await payload.find({
        collection: 'pages',
        draft: false,
        limit: 1,
        pagination: false,
        overrideAccess: false,
        where: { and: [{ slug: { equals: pageSlug } }, { tenant: { equals: current!.id } }] },
      })
      expect(result.docs[0]?.slug).toBe(pageSlug)
    } finally {
      await deleteTestUser(payload, user.id)
      await deleteTestUser(payload, shield.id).catch(() => undefined)
      await payload.update({ collection: 'events', id: shown.id, data: { isActive: false } })
    }
  })
})
