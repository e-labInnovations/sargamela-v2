import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from 'payload'

import { revalidateTag } from 'next/cache'

import { EVENTS_CACHE_TAG } from '@/utilities/events/getEventsCache'

const revalidate = (
  payload: Parameters<CollectionAfterChangeHook>[0]['req']['payload'],
  context: Record<string, unknown>,
) => {
  if (context.disableRevalidate) return
  try {
    revalidateTag(EVENTS_CACHE_TAG, { expire: 0 })
  } catch (error) {
    // Throws outside a Next request (scripts, int tests); not an error here.
    payload.logger.debug(`Skipped revalidating ${EVENTS_CACHE_TAG}: ${String(error)}`)
  }
}

/** Invalidates the cached events lookups (domains, active event). */
export const revalidateEventsAfterChange: CollectionAfterChangeHook = ({
  doc,
  req: { payload, context },
}) => {
  revalidate(payload, context)
  return doc
}

export const revalidateEventsAfterDelete: CollectionAfterDeleteHook = ({
  doc,
  req: { payload, context },
}) => {
  revalidate(payload, context)
  return doc
}
