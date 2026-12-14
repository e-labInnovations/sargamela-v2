import { importExportPlugin } from '@payloadcms/plugin-import-export'

import { isSuperAdmin, superAdminOnly } from '@/access/roles'
import type { User } from '@/payload-types'

type CollectionOverride = NonNullable<
  Parameters<typeof importExportPlugin>[0]['overrideExportCollection']
>

/**
 * The `exports` and `imports` documents are not tied to an event, and the plugin does not
 * record who created them. A saved export holds every row the creator could read, so only
 * super admins may read or delete them. Anyone logged in may still create one: exports and
 * imports run with the creator's own access (`overrideAccess: false`), so an event admin
 * only exports or imports their own events. The plugin keeps `update` closed.
 */
const superAdminDocs: CollectionOverride = ({ collection }) => ({
  ...collection,
  access: {
    ...collection.access,
    read: superAdminOnly,
    delete: superAdminOnly,
  },
  admin: {
    ...collection.admin,
    hidden: ({ user }) => !isSuperAdmin(user as unknown as User),
  },
})

// Payload 3.71+ takes per-collection objects. (The old list also named `eventCategories`,
// which is not a collection and was ignored; it is dropped here.)
//
// Imports MUST run synchronously inside the upload request (`disableJobsQueue`). The sync
// path calls `payload.create({ req, user, overrideAccess: false })` with the admin's own
// request, so the multi-tenant `tenant` default (read from the `payload-tenant` cookie on
// `req.headers`) and the event lock hooks apply. A queued job has a cookie-less request,
// so rows would get no event.
export const importExport = importExportPlugin({
  collections: [
    { slug: 'participants', import: { disableJobsQueue: true } },
    { slug: 'competitionItems', import: { disableJobsQueue: true } },
  ],
  overrideExportCollection: superAdminDocs,
  overrideImportCollection: superAdminDocs,
})

export default importExport
