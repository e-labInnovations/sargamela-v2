import { getPayload, type Payload } from 'payload'
import config from '@/payload.config'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { User } from '@/payload-types'

import { createTestEvent, deleteTestEvent, seedEventData, uniqueSlug } from './helpers/events'
import { createTestUser, deleteTestUser } from './helpers/users'

let payload: Payload
const eventIds: string[] = []
const userIds: string[] = []
const mediaIds: string[] = []

const scoped = [
  'participants',
  'competitionCategories',
  'competitionItems',
  'pages',
  'eventSettings',
  'eventSeo',
] as const

describe('event admin sees and edits only their events', () => {
  let a: string
  let b: string
  let c: string
  let eventAdmin: User
  let superAdmin: User
  let cParticipantId: string
  let aParticipantId: string

  const asAdmin = () => ({ user: eventAdmin, overrideAccess: false as const })
  const asSuper = () => ({ user: superAdmin, overrideAccess: false as const })

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    a = (await createTestEvent(payload, { slug: uniqueSlug('scope-a') })).id
    b = (await createTestEvent(payload, { slug: uniqueSlug('scope-b') })).id
    c = (await createTestEvent(payload, { slug: uniqueSlug('scope-c') })).id
    eventIds.push(a, b, c)

    // ogImage is a required upload; insert a bare media row so no file is written to disk.
    const media = await payload.db.create({
      collection: 'media',
      data: { alt: 'test', filename: `${uniqueSlug('scope')}.png` },
    })
    mediaIds.push(media.id as string)

    for (const id of [a, b, c]) {
      const seeded = await seedEventData(payload, id, {
        participants: ['P'],
        categories: ['Cat'],
        items: [{ title: 'Song', category: 'Cat', type: 'individual' }],
      })
      if (id === a) aParticipantId = seeded.participants[0].id
      if (id === c) cParticipantId = seeded.participants[0].id
      await payload.create({
        collection: 'eventSettings',
        data: { tenant: id, festName: `Fest ${id}`, gradeSystem: [{ key: 'a', grade: 'A', groupPoints: 3, individualPoints: 3 }] } as never,
      })
      await payload.create({
        collection: 'eventSeo',
        data: { tenant: id, siteName: 's', siteDescription: 'd', siteUrl: 'https://example.test', ogImage: media.id } as never,
      })
      await payload.create({
        collection: 'pages',
        draft: true,
        data: { tenant: id, title: 'Home', slug: 'home', layout: [], _status: 'draft' } as never,
      })
    }

    superAdmin = await createTestUser(payload, { role: 'super-admin' })
    eventAdmin = await createTestUser(payload, { role: 'event-admin', events: [a, b] })
    userIds.push(superAdmin.id, eventAdmin.id)
  })

  afterAll(async () => {
    for (const id of userIds) await deleteTestUser(payload, id)
    for (const id of eventIds) {
      await payload.update({ collection: 'events', id, data: { locked: false } })
      await deleteTestEvent(payload, id)
    }
    for (const id of mediaIds) await payload.db.deleteOne({ collection: 'media', where: { id: { equals: id } } })
  })

  it.each(scoped)('%s find returns only assigned events rows', async (collection) => {
    const { docs } = await payload.find({
      collection,
      limit: 1000,
      depth: 0,
      pagination: false,
      ...asAdmin(),
    })
    const tenants = new Set(docs.map((d) => (d as { tenant: string }).tenant))
    expect(tenants).toEqual(new Set([a, b]))
  })

  it('cannot create a participant in an unassigned event', async () => {
    await expect(
      payload.create({ collection: 'participants', data: { name: 'x', tenant: c }, ...asAdmin() }),
    ).rejects.toThrow()
  })

  it('cannot update or delete a row of an unassigned event', async () => {
    await expect(
      payload.update({ collection: 'participants', id: cParticipantId, data: { name: 'x' }, ...asAdmin() }),
    ).rejects.toThrow()
    await expect(
      payload.delete({ collection: 'participants', id: cParticipantId, ...asAdmin() }),
    ).rejects.toThrow()
  })

  it('can create, update and delete in an assigned event', async () => {
    const created = await payload.create({
      collection: 'participants',
      data: { name: 'ok', tenant: a },
      ...asAdmin(),
    })
    await payload.update({ collection: 'participants', id: created.id, data: { name: 'ok2' }, ...asAdmin() })
    await payload.delete({ collection: 'participants', id: created.id, ...asAdmin() })
  })

  it('writes to a locked event are refused', async () => {
    await payload.update({ collection: 'events', id: a, data: { locked: true }, ...asSuper() })
    try {
      await expect(
        payload.update({ collection: 'participants', id: aParticipantId, data: { name: 'x' }, ...asAdmin() }),
      ).rejects.toThrow(/locked/i)
    } finally {
      await payload.update({ collection: 'events', id: a, data: { locked: false }, ...asSuper() })
    }
  })
})
