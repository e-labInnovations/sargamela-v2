import type { Payload } from 'payload'

import type { User } from '@/payload-types'

import { uniqueSlug } from './events'

export const createTestUser = async (
  payload: Payload,
  {
    role,
    events = [],
    email = `${uniqueSlug('user')}@example.test`,
  }: { role: 'super-admin' | 'event-admin'; events?: string[]; email?: string },
): Promise<User> => {
  return payload.create({
    collection: 'users',
    data: {
      email,
      password: 'test-password-123',
      role,
      tenants: events.map((tenant) => ({ tenant })),
    } as never,
  })
}

export const deleteTestUser = async (payload: Payload, id: string): Promise<void> => {
  await payload.delete({ collection: 'users', id })
}

export const BASELINE_SUPER_ADMIN_EMAIL = 'baseline-super-admin@example.test'

/**
 * Guarantees one permanent super admin exists. Tests never delete it, so the
 * "last super admin" delete guard and the "first user becomes super admin" rule
 * behave the same whatever else is in the users table. Idempotent.
 */
export const ensureBaselineSuperAdmin = async (payload: Payload): Promise<User> => {
  const { docs } = await payload.find({
    collection: 'users',
    where: { email: { equals: BASELINE_SUPER_ADMIN_EMAIL } },
    limit: 1,
    depth: 0,
  })
  if (docs[0]) return docs[0]
  return createTestUser(payload, { role: 'super-admin', email: BASELINE_SUPER_ADMIN_EMAIL })
}
