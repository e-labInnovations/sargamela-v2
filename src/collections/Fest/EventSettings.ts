import type { CollectionConfig } from 'payload'

import { anyone } from '@/access/anyone'
import { authenticated } from '@/access/authenticated'
import {
  rejectIfEventLockedBeforeChange,
  rejectIfEventLockedBeforeDelete,
} from '@/hooks/rejectIfEventLocked'
import { revalidateEventTag } from '@/hooks/revalidateEventTag'
import { settingsFields } from '@/globals/settingsFields'

/**
 * Per-event fest settings. One document per event: the multi-tenant plugin treats it as a
 * global (`isGlobal: true`) and makes its `tenant` field unique.
 * Read is public because the public site renders these settings.
 */
export const EventSettings: CollectionConfig<'eventSettings'> = {
  slug: 'eventSettings',
  labels: {
    singular: 'Event Settings',
    plural: 'Event Settings',
  },
  admin: {
    useAsTitle: 'festName',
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
    afterChange: [revalidateEventTag('settings')],
  },
  timestamps: true,
  fields: settingsFields,
}

export default EventSettings
