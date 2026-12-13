import { getPayload, Payload, type RequiredDataFromCollectionSlug } from 'payload'
import config from '@/payload.config'
import type { EventSetting } from '@/payload-types'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { getDetailedScoreboardData, getFullData, getScoreboardData } from '@/endpoints'
import { calculateParticipantPoints as calculateParticipantPointsBreakdownFull } from '@/utilities/calculatePoints'
import { calculateParticipantPoints } from '@/utilities/calculateParticipantPoints'
import { calculateParticipantPointsBreakdown } from '@/utilities/calculateParticipantPointsBreakdown'

import { createTestEvent, deleteTestEvent, seedEventData, uniqueSlug } from './helpers/events'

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
})
