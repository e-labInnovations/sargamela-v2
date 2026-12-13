import { importExportPlugin } from '@payloadcms/plugin-import-export'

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
})

export default importExport
