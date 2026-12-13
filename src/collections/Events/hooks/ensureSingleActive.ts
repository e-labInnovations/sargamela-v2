import type { CollectionAfterChangeHook, CollectionAfterOperationHook } from 'payload'

import type { Event } from '@/payload-types'

/**
 * At most one event may be active. When a doc is saved with `isActive`, clear the flag on
 * every other event in the same transaction (`req` is passed through).
 */
export const ensureSingleActive: CollectionAfterChangeHook<Event> = async ({ doc, req }) => {
  // The inner update only deactivates events, so it re-enters this hook with `isActive: false`
  // and stops here. (No context flag: Payload merges nested context into the shared
  // `req.context`, which would leak into later docs of a bulk update.)
  if (!doc.isActive) return doc

  await req.payload.update({
    collection: 'events',
    where: {
      and: [{ id: { not_equals: doc.id } }, { isActive: { equals: true } }],
    },
    data: { isActive: false },
    req,
  })

  return doc
}

/**
 * Bulk updates run the per-doc `afterChange` hooks concurrently, so two docs set active in one
 * request can deactivate each other (leaving none active). After the whole operation, make the
 * last active doc of the result the only active event.
 */
export const ensureSingleActiveAfterOperation: CollectionAfterOperationHook<'events'> = async ({
  operation,
  result,
  req,
}) => {
  let docs: Event[] = []
  if (operation === 'update') docs = (result as { docs: Event[] }).docs
  else if (operation === 'create' || operation === 'updateByID') docs = [result as Event]

  const winner = docs.filter((doc) => doc.isActive).at(-1)
  if (!winner) return result

  await req.payload.update({
    collection: 'events',
    where: { and: [{ id: { not_equals: winner.id } }, { isActive: { equals: true } }] },
    data: { isActive: false },
    req,
  })
  const current = await req.payload.findByID({
    collection: 'events',
    id: winner.id,
    depth: 0,
    req,
  })
  if (!current.isActive) {
    await req.payload.update({
      collection: 'events',
      id: winner.id,
      data: { isActive: true },
      req,
    })
  }
  return result
}
