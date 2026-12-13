import type { Payload } from 'payload'

import type { Event } from '@/payload-types'

/** Unique suffix so parallel/re-run tests never collide on unique slugs. */
export const uniqueSlug = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

const slugify = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

export const createTestEvent = async (
  payload: Payload,
  {
    slug,
    isActive = false,
    locked = false,
    domains = [],
  }: { slug: string; isActive?: boolean; locked?: boolean; domains?: string[] },
): Promise<Event> => {
  return payload.create({
    collection: 'events',
    data: {
      name: slug,
      slug,
      isActive,
      locked,
      domains: domains.map((domain) => ({ domain })),
    },
  })
}

export const seedEventData = async (
  payload: Payload,
  eventId: number,
  {
    participants,
    categories,
    items,
  }: {
    participants: string[]
    categories: string[]
    items: { title: string; category: string; type: 'group' | 'individual' }[]
  },
) => {
  const createdParticipants = []
  for (const name of participants) {
    createdParticipants.push(
      await payload.create({ collection: 'participants', data: { name, tenant: eventId } }),
    )
  }

  const categoryIdsByName = new Map<string, number>()
  const createdCategories = []
  for (const name of categories) {
    const category = await payload.create({
      collection: 'competitionCategories',
      // Category slugs are globally unique, so suffix the event id.
      data: { name, slug: `${slugify(name)}-${eventId}`, order: 0, tenant: eventId },
    })
    categoryIdsByName.set(name, category.id)
    createdCategories.push(category)
  }

  const createdItems = []
  for (const { title, category, type } of items) {
    const categoryId = categoryIdsByName.get(category)
    if (categoryId === undefined) {
      throw new Error(`seedEventData: unknown category "${category}" for item "${title}"`)
    }
    createdItems.push(
      await payload.create({
        collection: 'competitionItems',
        data: { title, category: categoryId, type, order: 0, tenant: eventId },
      }),
    )
  }

  return {
    participants: createdParticipants,
    categories: createdCategories,
    items: createdItems,
  }
}

/** Deletes an event and every tenant-scoped document that belongs to it. */
export const deleteTestEvent = async (payload: Payload, eventId: number): Promise<void> => {
  const scoped = [
    'competitionItems',
    'competitionCategories',
    'participants',
    'pages',
    'eventSettings',
    'eventSeo',
  ] as const
  for (const collection of scoped) {
    await payload.delete({ collection, where: { tenant: { equals: eventId } } })
  }
  await payload.delete({ collection: 'events', id: eventId })
}
