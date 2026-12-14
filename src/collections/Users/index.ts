import type { CollectionConfig } from 'payload'

import { authenticated } from '../../access/authenticated'
import { isSuperAdmin, superAdminField, superAdminOnly } from '../../access/roles'
import {
  guardSuperAdmins,
  preventProtectedUserDeletion,
  setFirstUserSuperAdmin,
} from './hooks'

export const Users: CollectionConfig = {
  slug: 'users',
  access: {
    admin: authenticated,
    create: superAdminOnly,
    delete: superAdminOnly,
    read: ({ req: { user } }) => {
      if (!user) return false
      if (isSuperAdmin(user)) return true
      return { id: { equals: user.id } }
    },
    update: ({ req: { user } }) => {
      if (!user) return false
      if (isSuperAdmin(user)) return true
      return { id: { equals: user.id } }
    },
  },
  admin: {
    defaultColumns: ['name', 'email', 'role'],
    useAsTitle: 'name',
  },
  auth: true,
  fields: [
    {
      name: 'name',
      type: 'text',
    },
    {
      name: 'role',
      type: 'select',
      options: [
        { label: 'Super admin', value: 'super-admin' },
        { label: 'Event admin', value: 'event-admin' },
      ],
      defaultValue: 'event-admin',
      required: true,
      saveToJWT: true,
      access: { create: superAdminField, update: superAdminField },
      admin: { position: 'sidebar' },
    },
  ],
  hooks: {
    beforeValidate: [setFirstUserSuperAdmin],
    beforeChange: [guardSuperAdmins],
    beforeDelete: [preventProtectedUserDeletion],
  },
  timestamps: true,
}
