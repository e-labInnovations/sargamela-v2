import type { CollectionSlug } from 'payload'

/** Collections that carry the multi-tenant plugin's `tenant` field (one tenant = one event). */
export const tenantScopedCollections = [
  'participants',
  'competitionCategories',
  'competitionItems',
  'pages',
  'eventSettings',
  'eventSeo',
] as const satisfies readonly CollectionSlug[]
