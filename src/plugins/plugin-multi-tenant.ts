import { multiTenantPlugin } from '@payloadcms/plugin-multi-tenant'

import { isSuperAdmin, superAdminField } from '@/access/roles'
import type { Config } from '@/payload-types'

/**
 * One tenant = one Sargamela event (`events` collection). The tenant field keeps the
 * plugin default name `tenant`. Super admins access every event; event admins only the events in their `tenants`.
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
  userHasAccessToAllTenants: (user) => isSuperAdmin(user),
  // Only super admins may assign events to users.
  tenantsArrayField: {
    arrayFieldAccess: { create: superAdminField, update: superAdminField },
    tenantFieldAccess: { create: superAdminField, update: superAdminField },
  },
  // Kept off: event admins can only read themselves, so the users list filter is moot.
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
