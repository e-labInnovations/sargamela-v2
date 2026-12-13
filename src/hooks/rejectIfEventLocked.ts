import type { CollectionBeforeChangeHook, CollectionBeforeDeleteHook, PayloadRequest } from 'payload'
import { APIError } from 'payload'

const LOCKED_MESSAGE = 'This event is locked. Unlock it to make changes.'

type TenantRef = string | number | { id: string | number } | null | undefined

const tenantId = (tenant: TenantRef): string | number | undefined => {
  if (tenant === null || tenant === undefined) return undefined
  return typeof tenant === 'object' ? tenant.id : tenant
}

/** Throws a 403 when any of the given events is locked. Loads events with `req` (same transaction). */
const assertEventsUnlocked = async (
  req: PayloadRequest,
  ids: (string | number | undefined)[],
): Promise<void> => {
  const unique = [...new Set(ids.filter((id): id is string | number => id !== undefined))]
  for (const id of unique) {
    const event = await req.payload.findByID({
      collection: 'events',
      id,
      depth: 0,
      select: { locked: true },
      req,
    })
    if (event.locked) throw new APIError(LOCKED_MESSAGE, 403)
  }
}

/**
 * Rejects create/update on tenant-scoped docs whose event is locked. When a doc moves between
 * events, both the original and the new event must be unlocked.
 * Escape hatch: set `req.context.allowLockedWrite = true`.
 */
export const rejectIfEventLockedBeforeChange: CollectionBeforeChangeHook = async ({
  data,
  originalDoc,
  req,
}) => {
  if (req.context?.allowLockedWrite === true) return data

  await assertEventsUnlocked(req, [
    tenantId(data?.tenant as TenantRef),
    tenantId(originalDoc?.tenant as TenantRef),
  ])
  return data
}

/** Rejects deletes of tenant-scoped docs whose event is locked. */
export const rejectIfEventLockedBeforeDelete: CollectionBeforeDeleteHook = async ({
  collection,
  id,
  req,
}) => {
  if (req.context?.allowLockedWrite === true) return

  const doc = await req.payload.findByID({
    collection: collection.slug,
    id,
    depth: 0,
    req,
  })
  await assertEventsUnlocked(req, [tenantId((doc as { tenant?: TenantRef }).tenant)])
}
