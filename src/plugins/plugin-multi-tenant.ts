import { multiTenantPlugin } from '@payloadcms/plugin-multi-tenant'

import type { Config } from '@/payload-types'

/**
 * One tenant = one Sargamela event (`events` collection). The tenant field keeps the
 * plugin default name `tenant`. Every logged-in admin can access every event.
 *
 * NOTE: the plugin only scopes admin/REST access. Server-side Local API reads on
 * tenant-scoped collections must still filter by `tenant` explicitly.
 */
export const multiTenant = multiTenantPlugin<Config>({
  tenantsSlug: 'events',
  collections: {
    participants: {},
    competitionCategories: {},
    competitionItems: {},
    pages: {},
    eventSettings: { isGlobal: true },
    eventSeo: { isGlobal: true },
  },
  userHasAccessToAllTenants: (user) => Boolean(user),
  tenantsArrayField: { includeDefaultField: false },
})

export default multiTenant
