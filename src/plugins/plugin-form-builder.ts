import { formBuilderPlugin } from '@payloadcms/plugin-form-builder'
import { anyone } from '@/access/anyone'
import { isSuperAdmin, superAdminOnly } from '@/access/roles'
import type { User } from '@/payload-types'
import { lexicalEditor, FixedToolbarFeature, HeadingFeature } from '@payloadcms/richtext-lexical'

// Event admins can't manage forms or read submissions, so keep both out of their nav.
const hiddenFromEventAdmins = ({ user }: { user: unknown }) => !isSuperAdmin(user as User)

export const formBuilder = formBuilderPlugin({
  fields: {
    payment: false,
  },
  // Forms are shared across events and managed by super admins only. Reads stay public:
  // the public page query populates a page's form block anonymously.
  formOverrides: {
    admin: { hidden: hiddenFromEventAdmins },
    access: {
      read: anyone,
      create: superAdminOnly,
      update: superAdminOnly,
      delete: superAdminOnly,
    },
    fields: ({ defaultFields }) => {
      return defaultFields.map((field) => {
        if ('name' in field && field.name === 'confirmationMessage') {
          return {
            ...field,
            editor: lexicalEditor({
              features: ({ rootFeatures }) => {
                return [
                  ...rootFeatures,
                  FixedToolbarFeature(),
                  HeadingFeature({ enabledHeadingSizes: ['h1', 'h2', 'h3', 'h4'] }),
                ]
              },
            }),
          }
        }
        return field
      })
    },
  },
  // Anyone may submit a form; only super admins may read or manage submissions.
  formSubmissionOverrides: {
    admin: { hidden: hiddenFromEventAdmins },
    access: {
      create: anyone,
      read: superAdminOnly,
      update: superAdminOnly,
      delete: superAdminOnly,
    },
  },
})

export default formBuilder
