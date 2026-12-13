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
  // Keep in sync with `tenantScopedCollections`.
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
  // Users have no `tenants` array (above), so the plugin's users list filter on
  // `tenants.tenant` would make the admin Users list throw once an event is selected.
  useUsersTenantFilter: false,
  // Admins must see every event (to switch the active one, lock or clone), not only the
  // event currently selected in the tenant selector.
  useTenantsListFilter: false,
  // The plugin's cleanup cascades deletes outside the request transaction and queries a
  // users `tenants` field we don't have. Events with data are refused instead
  // (see `preventDeleteWithData`).
  cleanupAfterTenantDelete: false,
  // The plugin calls an event a "tenant" in its admin labels.
  i18n: {
    translations: {
      en: {
        'nav-tenantSelector-label': 'Event',
        'field-assignedTenant-label': 'Event',
        'assign-tenant-button-label': 'Assign Event',
      },
    },
  },
})

export default multiTenant
