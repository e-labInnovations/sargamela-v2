import type { CollectionAfterChangeHook, CollectionAfterDeleteHook, Payload } from 'payload'

import { revalidateTag } from 'next/cache'

import { EVENTS_CACHE_TAG } from '@/utilities/events/getEventsCache'

/** Delay for the second revalidation, long enough for the surrounding transaction to commit. */
export const POST_COMMIT_REVALIDATE_DELAY_MS = 2000

/** Next throws these when called outside a request (scripts, int tests); expected, not an error. */
export const isOutsideNextRequest = (error: unknown): boolean =>
  error instanceof Error &&
  /outside a request scope|static generation store|workStore|incrementalCache/i.test(error.message)

const revalidateNow = (payload: Payload) => {
  try {
    revalidateTag(EVENTS_CACHE_TAG, { expire: 0 })
  } catch (error) {
    if (isOutsideNextRequest(error)) {
      payload.logger.debug(`Skipped revalidating ${EVENTS_CACHE_TAG}: ${String(error)}`)
    } else {
      payload.logger.warn(`Failed to revalidate ${EVENTS_CACHE_TAG}: ${String(error)}`)
    }
  }
}

const revalidate = (payload: Payload, context: Record<string, unknown>) => {
  if (context.disableRevalidate) return

  revalidateNow(payload)

  // This hook runs before the Payload transaction commits (Payload has no after-commit hook), so
  // a request landing between this call and the commit can re-cache pre-commit data. Revalidate
  // again shortly after; the 60s `revalidate` on the cache entries is the final safety net.
  const timer = setTimeout(() => revalidateNow(payload), POST_COMMIT_REVALIDATE_DELAY_MS)
  timer.unref?.()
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
