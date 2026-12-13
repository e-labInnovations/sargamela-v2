import type { CollectionConfig } from 'payload'

import { anyone } from '@/access/anyone'
import { authenticated } from '@/access/authenticated'
import {
  rejectIfEventLockedBeforeChange,
  rejectIfEventLockedBeforeDelete,
} from '@/hooks/rejectIfEventLocked'
import { revalidateEventTag } from '@/hooks/revalidateEventTag'
import { seoFields } from '@/globals/seoFields'

/**
 * Per-event SEO. One document per event: the multi-tenant plugin treats it as a global
 * (`isGlobal: true`) and makes its `tenant` field unique.
 * Read is public because the public site renders SEO metadata.
 */
export const EventSeo: CollectionConfig<'eventSeo'> = {
  slug: 'eventSeo',
  labels: {
    singular: 'Event SEO',
    plural: 'Event SEO',
  },
  admin: {
    useAsTitle: 'siteName',
    group: 'Event',
  },
  access: {
    create: authenticated,
    delete: authenticated,
    read: anyone,
    update: authenticated,
  },
  hooks: {
    beforeChange: [rejectIfEventLockedBeforeChange],
    beforeDelete: [rejectIfEventLockedBeforeDelete],
    afterChange: [revalidateEventTag('seo')],
  },
  timestamps: true,
  fields: seoFields,
}

export default EventSeo
