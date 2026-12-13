import { getPayload, Payload, type RequiredDataFromCollectionSlug } from 'payload'
import config from '@/payload.config'
import type { EventSetting } from '@/payload-types'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { createTestEvent, deleteTestEvent, uniqueSlug } from './helpers/events'

let payload: Payload
const createdEventIds: number[] = []

describe('events (tenants)', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
  })

  afterAll(async () => {
    for (const id of createdEventIds) {
      await deleteTestEvent(payload, id)
    }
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

  it('scoped collections require a tenant', async () => {
    await expect(
      payload.create({ collection: 'participants', data: { name: 'X' } as never }),
    ).rejects.toThrow()
  })
})
