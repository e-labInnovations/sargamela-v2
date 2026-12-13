import { unstable_cache } from 'next/cache'
import type { Payload } from 'payload'

import type { Event } from '@/payload-types'

/** Tag revalidated by the Events collection hooks whenever any event changes. */
export const EVENTS_CACHE_TAG = 'events'

/**
 * Safety net: entries expire after this many seconds even if a revalidation raced with the
 * transaction commit and re-cached pre-commit data.
 */
export const EVENTS_CACHE_REVALIDATE_SECONDS = 60

/**
 * `unstable_cache` needs Next's incremental cache, which does not exist in scripts and int
 * tests; there the lookup simply runs uncached.
 */
const cached = async <T>(keyParts: string[], load: () => Promise<T>): Promise<T> => {
  try {
    return await unstable_cache(load, keyParts, {
      tags: [EVENTS_CACHE_TAG],
      revalidate: EVENTS_CACHE_REVALIDATE_SECONDS,
    })()
  } catch (error) {
    if (error instanceof Error && /incrementalCache/i.test(error.message)) return load()
    throw error
  }
}

/** Events that have at least one domain (used for host matching). Cached, tag `events`. */
export const getEventsWithDomains = (payload: Payload): Promise<Event[]> =>
  cached(['events', 'with-domains'], async () => {
    const { docs } = await payload.find({
      collection: 'events',
      where: { 'domains.domain': { exists: true } },
      limit: 0,
      depth: 0,
      pagination: false,
    })
    return docs
  })

/** The active event, if any. Cached, tag `events`. */
export const getActiveEvent = (payload: Payload): Promise<Event | null> =>
  cached(['events', 'active'], async () => {
    const { docs } = await payload.find({
      collection: 'events',
      where: { isActive: { equals: true } },
      sort: '-updatedAt',
      limit: 1,
      depth: 0,
      pagination: false,
    })
    return docs[0] ?? null
  })
