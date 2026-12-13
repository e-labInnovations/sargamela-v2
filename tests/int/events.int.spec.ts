import {
  getPayload,
  Payload,
  type PayloadRequest,
  type RequiredDataFromCollectionSlug,
} from 'payload'
import config from '@/payload.config'
import type { EventSetting } from '@/payload-types'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { createTestEvent, deleteTestEvent, uniqueSlug } from './helpers/events'

let payload: Payload
const createdEventIds: string[] = []

describe('events (tenants)', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
  })

  afterAll(async () => {
    for (const id of createdEventIds) {
      await deleteTestEvent(payload, id)
    }
  })

  it('ids are uuids', async () => {
    const event = await createTestEvent(payload, { slug: uniqueSlug('uuid') })
    createdEventIds.push(event.id)
    const participant = await payload.create({
      collection: 'participants',
      data: { name: 'Uuid Person', tenant: event.id },
    })
    expect(event.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(participant.id).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('only one event stays active', async () => {
    const a = await createTestEvent(payload, { slug: uniqueSlug('active-a'), isActive: true })
    createdEventIds.push(a.id)
    const b = await createTestEvent(payload, { slug: uniqueSlug('active-b'), isActive: true })
    createdEventIds.push(b.id)

    const aAfter = await payload.findByID({ collection: 'events', id: a.id })
    const bAfter = await payload.findByID({ collection: 'events', id: b.id })

    expect(aAfter.isActive).toBe(false)
    expect(bAfter.isActive).toBe(true)
  })

  it('a bulk update activating several events leaves exactly one active', async () => {
    const a = await createTestEvent(payload, { slug: uniqueSlug('bulk-a') })
    const b = await createTestEvent(payload, { slug: uniqueSlug('bulk-b') })
    createdEventIds.push(a.id, b.id)

    await payload.update({
      collection: 'events',
      where: { id: { in: [a.id, b.id] } },
      data: { isActive: true },
    })

    const { docs } = await payload.find({
      collection: 'events',
      where: { id: { in: [a.id, b.id] }, isActive: { equals: true } },
      pagination: false,
    })
    expect(docs).toHaveLength(1)
  })

  it('eventSettings is one per event', async () => {
    const event = await createTestEvent(payload, { slug: uniqueSlug('settings') })
    createdEventIds.push(event.id)

    // Remaining required fields are filled from their defaultValue at runtime.
    const settingsData = (festName: string) =>
      ({
        festName,
        tenant: event.id,
      }) as Partial<EventSetting> as RequiredDataFromCollectionSlug<'eventSettings'>

    await payload.create({ collection: 'eventSettings', data: settingsData('First') })

    await expect(
      payload.create({ collection: 'eventSettings', data: settingsData('Second') }),
    ).rejects.toThrow()
  })

  it('domains are lowercased and unique across events', async () => {
    const domain = `${uniqueSlug('d')}.example.test`
    const a = await createTestEvent(payload, {
      slug: uniqueSlug('domain-a'),
      domains: [`  ${domain.toUpperCase()} `],
    })
    createdEventIds.push(a.id)
    expect(a.domains?.[0]?.domain).toBe(domain)

    await expect(
      createTestEvent(payload, { slug: uniqueSlug('domain-b'), domains: [domain] }),
    ).rejects.toThrow()
  })

  it('deleting an event with data is refused', async () => {
    const event = await createTestEvent(payload, { slug: uniqueSlug('delete-full') })
    createdEventIds.push(event.id)
    const participant = await payload.create({
      collection: 'participants',
      data: { name: 'Keep me', tenant: event.id },
    })

    await expect(payload.delete({ collection: 'events', id: event.id })).rejects.toThrow(
      'This event still has data',
    )

    const stillThere = await payload.findByID({ collection: 'events', id: event.id })
    expect(stillThere.id).toBe(event.id)
    const participantAfter = await payload.findByID({
      collection: 'participants',
      id: participant.id,
    })
    expect(participantAfter.id).toBe(participant.id)
  })

  it('deleting an empty event works', async () => {
    const event = await createTestEvent(payload, { slug: uniqueSlug('delete-empty') })

    await payload.delete({ collection: 'events', id: event.id })

    const { totalDocs } = await payload.count({
      collection: 'events',
      where: { id: { equals: event.id } },
    })
    expect(totalDocs).toBe(0)
  })

  it('same category slug allowed in two events', async () => {
    const a = await createTestEvent(payload, { slug: uniqueSlug('cat-a') })
    createdEventIds.push(a.id)
    const b = await createTestEvent(payload, { slug: uniqueSlug('cat-b') })
    createdEventIds.push(b.id)
    const slug = uniqueSlug('juniors')

    await payload.create({
      collection: 'competitionCategories',
      data: { name: 'Juniors', slug, order: 0, tenant: a.id },
    })
    const inB = await payload.create({
      collection: 'competitionCategories',
      data: { name: 'Juniors', slug, order: 0, tenant: b.id },
    })

    expect(inB.slug).toBe(slug)
  })

  it('duplicate category slug in one event rejected', async () => {
    const event = await createTestEvent(payload, { slug: uniqueSlug('cat-dup') })
    createdEventIds.push(event.id)
    const slug = uniqueSlug('seniors')

    const first = await payload.create({
      collection: 'competitionCategories',
      data: { name: 'Seniors', slug, order: 0, tenant: event.id },
    })

    await expect(
      payload.create({
        collection: 'competitionCategories',
        data: { name: 'Seniors 2', slug, order: 1, tenant: event.id },
      }),
    ).rejects.toMatchObject({
      data: {
        errors: [
          expect.objectContaining({
            message: expect.stringContaining('already used in this event'),
          }),
        ],
      },
    })

    // Re-saving the same doc with its own slug is fine.
    const updated = await payload.update({
      collection: 'competitionCategories',
      id: first.id,
      data: { name: 'Seniors renamed' },
    })
    expect(updated.slug).toBe(slug)
  })

  it('admin users and events lists work with an event selected', async () => {
    const event = await createTestEvent(payload, { slug: uniqueSlug('list-filter-a') })
    createdEventIds.push(event.id)
    const other = await createTestEvent(payload, { slug: uniqueSlug('list-filter-b') })
    createdEventIds.push(other.id)

    // What the admin List view does: merge the collection's baseFilter, evaluated with the
    // tenant selector cookie, into the list query.
    const req = {
      payload,
      headers: new Headers({ cookie: `payload-tenant=${event.id}` }),
      user: null,
    } as unknown as PayloadRequest
    const listWhere = async (collection: 'users' | 'events') => {
      const baseFilter = payload.collections[collection].config.admin.baseFilter
      const where = baseFilter ? await baseFilter({ limit: 10, page: 1, req, sort: 'id' }) : null
      return where ?? undefined
    }

    await expect(
      payload.find({ collection: 'users', where: await listWhere('users'), limit: 1 }),
    ).resolves.toBeDefined()

    // Admins must see every event (to switch the active one, lock or clone), not only the
    // selected one.
    const { docs: events } = await payload.find({
      collection: 'events',
      where: await listWhere('events'),
      pagination: false,
      depth: 0,
    })
    const ids = events.map((doc) => doc.id)
    expect(ids).toEqual(expect.arrayContaining([event.id, other.id]))
  })

  it('scoped collections require a tenant', async () => {
    await expect(
      payload.create({ collection: 'participants', data: { name: 'X' } as never }),
    ).rejects.toThrow()
  })
})
