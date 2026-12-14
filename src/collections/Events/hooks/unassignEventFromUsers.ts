import type { CollectionBeforeDeleteHook } from 'payload'

import type { User } from '@/payload-types'

/**
 * Remove the event from every user's `tenants` before it is deleted. The `users_tenants`
 * row's `tenant_id` is NOT NULL, so the FK's ON DELETE SET NULL would otherwise make the
 * delete fail. Runs in the request transaction (`req`), after `preventDeleteWithData`.
 */
export const unassignEventFromUsers: CollectionBeforeDeleteHook = async ({ id, req }) => {
  const { docs } = await req.payload.find({
    collection: 'users',
    where: { 'tenants.tenant': { equals: id } },
    depth: 0,
    pagination: false,
    req,
  })

  for (const user of docs as User[]) {
    const tenants = (user.tenants ?? []).filter((row) => {
      const tenant = typeof row.tenant === 'object' ? row.tenant?.id : row.tenant
      return tenant !== id
    })
    await req.payload.update({
      collection: 'users',
      id: user.id,
      data: { tenants },
      depth: 0,
      req,
    })
  }
}
