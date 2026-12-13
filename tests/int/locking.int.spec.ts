import { getPayload, Payload } from 'payload'
import config from '@/payload.config'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { createTestEvent, deleteTestEvent, seedEventData, uniqueSlug } from './helpers/events'

let payload: Payload
const createdEventIds: string[] = []

const setLocked = (id: string, locked: boolean) =>
  payload.update({ collection: 'events', id, data: { locked } })

const seedEvent = async (prefix: string, locked: boolean) => {
  const event = await createTestEvent(payload, { slug: uniqueSlug(prefix) })
  createdEventIds.push(event.id)
  const seeded = await seedEventData(payload, event.id, {
    participants: ['P1'],
    categories: ['Cat'],
    items: [
      { title: 'Item A', category: 'Cat', type: 'individual' },
      { title: 'Item B', category: 'Cat', type: 'group' },
    ],
  })
  if (locked) await setLocked(event.id, true)
  return { event, ...seeded }
}

describe('locked events', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
  })

  afterAll(async () => {
    for (const id of createdEventIds) {
      await setLocked(id, false)
      await deleteTestEvent(payload, id)
    }
  })

  it('locked event rejects item update', async () => {
    const { items } = await seedEvent('lock-update', true)
    await expect(
      payload.update({ collection: 'competitionItems', id: items[0].id, data: { title: 'X' } }),
    ).rejects.toThrow(/locked/i)
    const after = await payload.findByID({ collection: 'competitionItems', id: items[0].id })
    expect(after.title).toBe('Item A')
  })

  it('locked event rejects create', async () => {
    const { event } = await seedEvent('lock-create', true)
    await expect(
      payload.create({ collection: 'participants', data: { name: 'New', tenant: event.id } }),
    ).rejects.toThrow(/locked/i)
  })

  it('locked event rejects bulk update', async () => {
    const { event, items } = await seedEvent('lock-bulk', true)
    const result = await payload.update({
      collection: 'competitionItems',
      where: { tenant: { equals: event.id } },
      data: { order: 9 },
    })
    expect(result.errors.length).toBeGreaterThan(0)
    for (const item of items) {
      const after = await payload.findByID({ collection: 'competitionItems', id: item.id })
      expect(after.order).toBe(0)
    }
  })

  it('locked event rejects delete', async () => {
    const { items } = await seedEvent('lock-delete', true)
    await expect(
      payload.delete({ collection: 'competitionItems', id: items[0].id }),
    ).rejects.toThrow(/locked/i)
    const still = await payload.findByID({ collection: 'competitionItems', id: items[0].id })
    expect(still.id).toBe(items[0].id)
  })

  it('locked event rejects bulk delete', async () => {
    const { event, items } = await seedEvent('lock-bulkdel', true)
    const result = await payload.delete({
      collection: 'competitionItems',
      where: { tenant: { equals: event.id } },
    })
    expect(result.errors.length).toBeGreaterThan(0)
    for (const item of items) {
      const still = await payload.findByID({ collection: 'competitionItems', id: item.id })
      expect(still.id).toBe(item.id)
    }
  })

  it('locked event rejects moving a doc out to another event', async () => {
    const { participants } = await seedEvent('lock-move', true)
    const other = await createTestEvent(payload, { slug: uniqueSlug('lock-move-to') })
    createdEventIds.push(other.id)
    await expect(
      payload.update({
        collection: 'participants',
        id: participants[0].id,
        data: { tenant: other.id },
      }),
    ).rejects.toThrow(/locked/i)
  })

  it('unlocking re-allows edits', async () => {
    const { event, items } = await seedEvent('lock-unlock', true)
    await setLocked(event.id, false)
    const updated = await payload.update({
      collection: 'competitionItems',
      id: items[0].id,
      data: { title: 'Renamed' },
    })
    expect(updated.title).toBe('Renamed')
  })

  it('unlocked event unaffected', async () => {
    const { event, items } = await seedEvent('lock-open', false)
    const updated = await payload.update({
      collection: 'competitionItems',
      id: items[0].id,
      data: { title: 'Renamed' },
    })
    expect(updated.title).toBe('Renamed')
    const created = await payload.create({
      collection: 'participants',
      data: { name: 'P2', tenant: event.id },
    })
    await payload.delete({ collection: 'participants', id: created.id })
  })
})
