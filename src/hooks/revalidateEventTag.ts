import type { CollectionAfterChangeHook } from 'payload'

import { revalidateTag } from 'next/cache'

import { isOutsideNextRequest } from '@/collections/Events/hooks/revalidateEvents'

type TenantValue = string | { id: string } | null | undefined

/**
 * Invalidates the cached per-event settings/seo (`event_<id>_<kind>`) after a change.
 * `revalidateTag` throws outside a Next request (scripts, int tests); that is not an error here.
 */
export const revalidateEventTag =
  (kind: 'settings' | 'seo'): CollectionAfterChangeHook =>
  ({ doc, req: { payload, context } }) => {
    if (context.disableRevalidate) return doc

    const tenant = (doc as { tenant?: TenantValue }).tenant
    const eventId = typeof tenant === 'object' && tenant !== null ? tenant.id : tenant
    if (!eventId) return doc

    try {
      revalidateTag(`event_${eventId}_${kind}`, { expire: 0 })
    } catch (error) {
      const message = `event_${eventId}_${kind}: ${String(error)}`
      if (isOutsideNextRequest(error)) payload.logger.debug(`Skipped revalidating ${message}`)
      else payload.logger.warn(`Failed to revalidate ${message}`)
    }
    return doc
  }
