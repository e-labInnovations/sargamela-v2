import { slugField, type TextField, type TextFieldSingleValidation } from 'payload'
import { text } from 'payload/shared'

type SlugFieldArgs = NonNullable<Parameters<typeof slugField>[0]>

const extractID = (value: unknown): number | string | undefined => {
  if (value && typeof value === 'object' && 'id' in value) {
    return (value as { id: number | string }).id
  }
  return typeof value === 'number' || typeof value === 'string' ? value : undefined
}

/**
 * Payload's `slugField()`, but unique per event (tenant) instead of across the whole table.
 * The global unique constraint is removed (index kept) and a validator rejects a slug that
 * another document of the same tenant already uses.
 */
export const tenantScopedSlugField = (args: SlugFieldArgs = {}) =>
  slugField({
    ...args,
    overrides: (row) => {
      const slugName = args.name ?? 'slug'
      const slug = row.fields.find(
        (field): field is TextField => 'name' in field && field.name === slugName,
      )
      if (!slug) throw new Error(`tenantScopedSlugField: "${slugName}" field not found`)

      slug.unique = false
      slug.index = true
      const validate: TextFieldSingleValidation = async (value, options) => {
        const base = await text(value, options)
        if (base !== true) return base

        const { collectionSlug, data, event, id, req } = options
        // Avoid a DB round-trip on every keystroke in the admin form; saves still validate.
        if (event === 'onChange' || !value || !collectionSlug) return true

        const tenant = extractID((data as { tenant?: unknown })?.tenant)
        if (tenant === undefined) return true // the tenant field reports its own error

        const { totalDocs } = await req.payload.count({
          collection: collectionSlug as 'pages' | 'competitionCategories',
          where: {
            and: [
              { [slugName]: { equals: value } },
              { tenant: { equals: tenant } },
              ...(id !== undefined ? [{ id: { not_equals: id } }] : []),
            ],
          },
          req,
        })
        return totalDocs > 0 ? `The slug "${value}" is already used in this event.` : true
      }
      slug.validate = validate

      return args.overrides ? args.overrides(row) : row
    },
  })
