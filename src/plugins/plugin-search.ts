import { searchPlugin } from '@payloadcms/plugin-search'
import { superAdminOnly } from '@/access/roles'
import { beforeSyncWithSearch } from '@/search/beforeSync'
import { searchFields } from '@/search/fieldOverrides'

export const search = searchPlugin({
  collections: [''],
  beforeSync: beforeSyncWithSearch,
  searchOverrides: {
    access: {
      read: superAdminOnly,
      create: superAdminOnly,
      update: superAdminOnly,
      delete: superAdminOnly,
    },
    fields: ({ defaultFields }) => {
      return [...defaultFields, ...searchFields]
    },
  },
})

export default search
