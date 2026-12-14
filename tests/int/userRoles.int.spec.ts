import { getPayload, Payload } from 'payload'
import config from '@/payload.config'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { guardSuperAdmins, setFirstUserSuperAdmin } from '@/collections/Users/hooks'
import type { User } from '@/payload-types'

import { createTestEvent, deleteTestEvent, uniqueSlug } from './helpers/events'
import { createTestUser, deleteTestUser } from './helpers/users'

let payload: Payload
const eventIds: string[] = []
const userIds: string[] = []

const makeUser = async (opts: Parameters<typeof createTestUser>[1]) => {
  const user = await createTestUser(payload, opts)
  userIds.push(user.id)
  return user
}

const reread = (id: string) => payload.findByID({ collection: 'users', id, depth: 0 })

describe('user roles', () => {
  let ownEvent: string
  let otherEvent: string
  let eventAdmin: User
  let superAdmin: User

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    ownEvent = (await createTestEvent(payload, { slug: uniqueSlug('roles-a') })).id
    otherEvent = (await createTestEvent(payload, { slug: uniqueSlug('roles-b') })).id
    eventIds.push(ownEvent, otherEvent)
    superAdmin = await makeUser({ role: 'super-admin' })
    eventAdmin = await makeUser({ role: 'event-admin', events: [ownEvent] })
  })

  afterAll(async () => {
    // Two super admins exist while cleaning up, so the last-super-admin guard never blocks.
    for (const id of userIds) {
      try {
        await deleteTestUser(payload, id)
      } catch {
        // protected / last super admin: leave it
      }
    }
    for (const id of eventIds) await deleteTestEvent(payload, id)
  })

  it('event admin reads only themselves', async () => {
    const res = await payload.find({
      collection: 'users',
      user: eventAdmin,
      overrideAccess: false,
    })
    expect(res.docs.map((d) => d.id)).toEqual([eventAdmin.id])
  })

  it('event admin cannot create users', async () => {
    await expect(
      payload.create({
        collection: 'users',
        data: { email: `${uniqueSlug('x')}@example.test`, password: 'test-password-123' } as never,
        user: eventAdmin,
        overrideAccess: false,
      }),
    ).rejects.toThrow(/not allowed|forbidden/i)
  })

  it('event admin cannot change own role or tenants', async () => {
    await payload.update({
      collection: 'users',
      id: eventAdmin.id,
      data: {
        role: 'super-admin',
        tenants: [{ tenant: otherEvent }],
        name: 'X',
      } as never,
      user: eventAdmin,
      overrideAccess: false,
    })
    const after = await reread(eventAdmin.id)
    expect(after.role).toBe('event-admin')
    expect(after.tenants?.map((t) => t.tenant)).toEqual([ownEvent])
    expect(after.name).toBe('X')
  })

  it('super admin can set role and tenants', async () => {
    const target = await makeUser({ role: 'event-admin' })
    await payload.update({
      collection: 'users',
      id: target.id,
      data: { role: 'super-admin', tenants: [{ tenant: ownEvent }] } as never,
      user: superAdmin,
      overrideAccess: false,
    })
    const after = await reread(target.id)
    expect(after.role).toBe('super-admin')
    expect(after.tenants?.map((t) => t.tenant)).toEqual([ownEvent])
  })

  it('protected user cannot be demoted', async () => {
    const existing = await payload.find({
      collection: 'users',
      where: { email: { equals: 'ashad@elabins.com' } },
      limit: 1,
    })
    const protectedUser =
      existing.docs[0] ?? (await makeUser({ role: 'super-admin', email: 'ashad@elabins.com' }))
    // The protected account may pre-exist in the shared test DB with another role.
    await payload.update({ collection: 'users', id: protectedUser.id, data: { role: 'super-admin' } })
    await makeUser({ role: 'super-admin' }) // ensure not the "last" one
    await expect(
      payload.update({
        collection: 'users',
        id: protectedUser.id,
        data: { role: 'event-admin' },
        user: superAdmin,
        overrideAccess: false,
      }),
    ).rejects.toThrow(/protected/i)
    expect((await reread(protectedUser.id)).role).toBe('super-admin')
  })

  it('with two super admins, demoting one succeeds', async () => {
    const a = await makeUser({ role: 'super-admin' })
    await makeUser({ role: 'super-admin' })
    await payload.update({
      collection: 'users',
      id: a.id,
      data: { role: 'event-admin' },
      user: a,
      overrideAccess: false,
    })
    expect((await reread(a.id)).role).toBe('event-admin')
  })

  it('guardSuperAdmins refuses demoting the last super admin (stubbed count)', async () => {
    const run = (count: number, email = 'x@example.test') =>
      guardSuperAdmins({
        data: { role: 'event-admin' },
        operation: 'update',
        originalDoc: { role: 'super-admin', email },
        req: { payload: { count: async () => ({ totalDocs: count }) } },
      } as never)
    await expect(run(1)).rejects.toThrow(/last super admin/i)
    await expect(run(2)).resolves.toEqual({ role: 'event-admin' })
    await expect(run(5, 'ashad@elabins.com')).rejects.toThrow(/protected/i)
  })

  it('first user becomes super admin', async () => {
    const run = (count: number) =>
      setFirstUserSuperAdmin({
        data: { email: 'a@b.c' },
        operation: 'create',
        req: { payload: { count: async () => ({ totalDocs: count }) } },
      } as never) as Promise<{ role?: string }>
    expect((await run(0)).role).toBe('super-admin')
    expect((await run(1)).role).toBeUndefined()
  })
})
