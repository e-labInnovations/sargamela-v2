import type { CollectionConfig } from 'payload'

import { anyone } from '@/access/anyone'
import { authenticated } from '@/access/authenticated'

import { cloneEventHandler } from './endpoints/clone'
import { ensureSingleActive, ensureSingleActiveAfterOperation } from './hooks/ensureSingleActive'
import { normalizeDomains } from './hooks/normalizeDomains'
import { preventDeleteWithData } from './hooks/preventDeleteWithData'
import { revalidateEventsAfterChange, revalidateEventsAfterDelete } from './hooks/revalidateEvents'

/**
 * Tenant collection: one document per Sargamela event.
 * Read is public because the public site resolves the current event from it.
 */
export const Events: CollectionConfig<'events'> = {
  slug: 'events',
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'slug', 'isActive', 'locked'],
    group: 'Event',
  },
  access: {
    create: authenticated,
    delete: authenticated,
    read: anyone,
    update: authenticated,
  },
  timestamps: true,
  endpoints: [{ path: '/:id/clone', method: 'post', handler: cloneEventHandler }],
  hooks: {
    beforeValidate: [normalizeDomains],
    afterChange: [ensureSingleActive, revalidateEventsAfterChange],
    afterOperation: [ensureSingleActiveAfterOperation],
    afterDelete: [revalidateEventsAfterDelete],
    beforeDelete: [preventDeleteWithData],
  },
  fields: [
    {
      name: 'cloneEvent',
      type: 'ui',
      admin: {
        position: 'sidebar',
        components: {
          Field: '@/components/Admin/CloneEventButton#CloneEventButton',
        },
      },
    },
    {
      name: 'name',
      type: 'text',
      required: true,
      admin: {
        description: 'Display name of the event, e.g. "Sargamela 2026-27"',
      },
    },
    {
      name: 'slug',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      admin: {
        description: 'Unique identifier of the event, e.g. "sargamela-2026-27"',
      },
    },
    {
      name: 'domains',
      type: 'array',
      admin: {
        description:
          'Hostnames that serve this event, e.g. "2026.sargamela.elabins.com". Each domain can belong to only one event.',
      },
      fields: [
        {
          name: 'domain',
          type: 'text',
          required: true,
        },
      ],
    },
    {
      name: 'isActive',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        position: 'sidebar',
        description:
          'The active event is shown on the main domain. Activating this event deactivates all others.',
      },
    },
    {
      name: 'locked',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        position: 'sidebar',
        description: 'Locked events cannot be edited.',
      },
    },
  ],
}

export default Events
