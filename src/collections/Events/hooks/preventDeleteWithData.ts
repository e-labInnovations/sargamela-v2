import { APIError, type CollectionBeforeDeleteHook } from 'payload'

import { tenantScopedCollections } from '../tenantScopedCollections'

/**
 * Refuse to delete an event that still owns documents in any tenant-scoped collection.
 * Replaces the plugin's cascading cleanup, which ran outside the request transaction.
 */
export const preventDeleteWithData: CollectionBeforeDeleteHook = async ({ id, req }) => {
  for (const collection of tenantScopedCollections) {
    const { totalDocs } = await req.payload.count({
      collection,
      where: { tenant: { equals: id } },
      req,
    })
    if (totalDocs > 0) {
      throw new APIError(
        'This event still has data. Remove or move its data before deleting it.',
        409,
      )
    }
  }
}
