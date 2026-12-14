import type { Access, CollectionConfig } from 'payload'

import { isSuperAdmin, superAdminField, superAdminOnly, userEventIds } from '@/access/roles'
import type { User } from '@/payload-types'

import { cloneEventHandler } from './endpoints/clone'
import { ensureSingleActive, ensureSingleActiveAfterOperation } from './hooks/ensureSingleActive'
import { normalizeDomains } from './hooks/normalizeDomains'
import { preventDeleteWithData } from './hooks/preventDeleteWithData'
import { revalidateEventsAfterChange, revalidateEventsAfterDelete } from './hooks/revalidateEvents'
import { unassignEventFromUsers } from './hooks/unassignEventFromUsers'

const assignedEventsOnly: Access = ({ req: { user } }) => {
  if (!user) return false
  if (isSuperAdmin(user as User)) return true
  return { id: { in: userEventIds(user as User) } }
}

/**
 * Tenant collection: one document per Sargamela event.
 * Public site resolution reads events server-side through the Local API without a user
 * (access bypassed), so REST/admin access is restricted: super admins see and manage all
 * events, event admins only see and rename the events assigned to them.
 */
export const Events: CollectionConfig<'events'> = {
  slug: 'events',
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'slug', 'isActive', 'locked'],
    group: 'Event',
  },
  access: {
    create: superAdminOnly,
    delete: superAdminOnly,
    read: assignedEventsOnly,
    update: assignedEventsOnly,
  },
  timestamps: true,
  endpoints: [{ path: '/:id/clone', method: 'post', handler: cloneEventHandler }],
  hooks: {
    beforeValidate: [normalizeDomains],
    afterChange: [ensureSingleActive, revalidateEventsAfterChange],
    afterOperation: [ensureSingleActiveAfterOperation],
    afterDelete: [revalidateEventsAfterDelete],
    beforeDelete: [preventDeleteWithData, unassignEventFromUsers],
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
      name: 'description',
      type: 'textarea',
      admin: {
        description: 'Optional note for admins, e.g. venue, dates or what makes this year different',
      },
    },
    {
      name: 'slug',
      access: { create: superAdminField, update: superAdminField },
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
      access: { create: superAdminField, update: superAdminField },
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
      access: { create: superAdminField, update: superAdminField },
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
      access: { create: superAdminField, update: superAdminField },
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
