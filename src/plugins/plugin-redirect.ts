import { redirectsPlugin } from '@payloadcms/plugin-redirects'
import { superAdminOnly } from '@/access/roles'
import { revalidateRedirects } from '@/hooks/revalidateRedirects'

export const redirects = redirectsPlugin({
  collections: ['pages'],
  overrides: {
    access: {
      read: superAdminOnly,
      create: superAdminOnly,
      update: superAdminOnly,
      delete: superAdminOnly,
    },
    // @ts-expect-error - This is a valid override, mapped fields don't resolve to the same type
    fields: ({ defaultFields }) => {
      return defaultFields.map((field) => {
        if ('name' in field && field.name === 'from') {
          return {
            ...field,
            admin: {
              description: 'You will need to rebuild the website when changing this field.',
            },
          }
        }
        return field
      })
    },
    hooks: {
      afterChange: [revalidateRedirects],
    },
  },
})

export default redirects
