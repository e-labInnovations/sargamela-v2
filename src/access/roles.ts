import type { Access, FieldAccess } from 'payload'

import type { User } from '@/payload-types'

export type Role = 'super-admin' | 'event-admin'

export const isSuperAdmin = (user: User | null | undefined): boolean =>
  user?.role === 'super-admin'

/** Ids of the events assigned to the user (`tenants[].tenant`, id or populated doc). */
export const userEventIds = (user: User | null | undefined): string[] => {
  const ids: string[] = []
  for (const row of user?.tenants ?? []) {
    const tenant = row?.tenant
    if (tenant === null || tenant === undefined) continue
    ids.push(typeof tenant === 'object' ? tenant.id : tenant)
  }
  return ids
}

export const canAccessEvent = (user: User | null | undefined, eventId: string): boolean =>
  isSuperAdmin(user) || userEventIds(user).includes(eventId)

export const superAdminOnly: Access = ({ req: { user } }) => isSuperAdmin(user as User | null)

export const superAdminField: FieldAccess = ({ req: { user } }) => isSuperAdmin(user as User | null)
