import type { CollectionAfterChangeHook } from 'payload'

import type { Event } from '@/payload-types'

/**
 * At most one event may be active. When a doc is saved with `isActive`, clear the flag on
 * every other event in the same transaction (`req` is passed through).
 */
export const ensureSingleActive: CollectionAfterChangeHook<Event> = async ({
  doc,
  req,
  context,
}) => {
  if (!doc.isActive || context.skipEnsureSingleActive) return doc

  await req.payload.update({
    collection: 'events',
    where: {
      and: [{ id: { not_equals: doc.id } }, { isActive: { equals: true } }],
    },
    data: { isActive: false },
    context: { skipEnsureSingleActive: true },
    req,
  })

  return doc
}
