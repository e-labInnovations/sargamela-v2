import { importExportPlugin } from '@payloadcms/plugin-import-export'

// Payload 3.71+ takes per-collection objects. (The old list also named `eventCategories`,
// which is not a collection and was ignored; it is dropped here.)
export const importExport = importExportPlugin({
  collections: [{ slug: 'participants' }, { slug: 'competitionItems' }],
})

export default importExport
