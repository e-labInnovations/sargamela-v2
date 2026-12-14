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
