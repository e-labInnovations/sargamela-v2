import { createLocalReq, getPayload, type Payload } from 'payload'
import config from '@/payload.config'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { cloneEventHandler } from '@/collections/Events/endpoints/clone'
import type { User } from '@/payload-types'

import { createTestEvent, deleteTestEvent, uniqueSlug } from './helpers/events'
import { createTestUser, deleteTestUser } from './helpers/users'

let payload: Payload
const eventIds: string[] = []
const userIds: string[] = []

describe('events collection access', () => {
  let a: string
  let b: string
  let eventAdmin: User
  let superAdmin: User

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    a = (await createTestEvent(payload, { slug: uniqueSlug('acc-a') })).id
    b = (await createTestEvent(payload, { slug: uniqueSlug('acc-b') })).id
    eventIds.push(a, b)
    superAdmin = await createTestUser(payload, { role: 'super-admin' })
    eventAdmin = await createTestUser(payload, { role: 'event-admin', events: [a] })
    userIds.push(superAdmin.id, eventAdmin.id)
  })

  afterAll(async () => {
    for (const id of userIds) await deleteTestUser(payload, id)
    for (const id of eventIds) await deleteTestEvent(payload, id)
  })

  const asAdmin = () => ({ user: eventAdmin, overrideAccess: false as const })
  const asSuper = () => ({ user: superAdmin, overrideAccess: false as const })

  it('event admin reads only assigned events', async () => {
    const { docs } = await payload.find({ collection: 'events', limit: 1000, ...asAdmin() })
    expect(docs.map((d) => d.id)).toEqual([a])
  })

  it('event admin cannot create or delete events', async () => {
    await expect(
      payload.create({
        collection: 'events',
        data: { name: 'n', slug: uniqueSlug('acc-new') },
        ...asAdmin(),
      }),
    ).rejects.toThrow()
    await expect(
      payload.delete({ collection: 'events', id: a, ...asAdmin() }),
    ).rejects.toThrow()
  })

  it('event admin can rename but not change protected fields', async () => {
    const before = await payload.findByID({ collection: 'events', id: a, depth: 0 })
    await payload.update({
      collection: 'events',
      id: a,
      data: { name: 'Renamed', isActive: true, locked: true, slug: 'x', domains: [{ domain: 'x.test' }] },
      ...asAdmin(),
    })
    const after = await payload.findByID({ collection: 'events', id: a, depth: 0 })
    expect(after.name).toBe('Renamed')
    expect(after.isActive).toBe(before.isActive)
    expect(after.locked).toBe(before.locked)
    expect(after.slug).toBe(before.slug)
    expect(after.domains ?? []).toEqual(before.domains ?? [])
  })

  it('event admin cannot update an unassigned event', async () => {
    await expect(
      payload.update({ collection: 'events', id: b, data: { name: 'nope' }, ...asAdmin() }),
    ).rejects.toThrow()
  })

  it('clone endpoint refuses event admins and allows super admins', async () => {
    const call = async (user: User) => {
      const req = await createLocalReq({ user: user as never }, payload)
      req.routeParams = { id: a }
      req.json = async () => ({ name: 'Copy', slug: uniqueSlug('acc-copy') })
      return cloneEventHandler(req)
    }
    expect((await call(eventAdmin)).status).toBe(403)
    const res = await call(superAdmin)
    expect(res.status).toBe(201)
    eventIds.push(((await res.json()) as { id: string }).id)
  })

  it('super admin may read, create, update and delete', async () => {
    const { docs } = await payload.find({ collection: 'events', limit: 1000, ...asSuper() })
    expect(docs.map((d) => d.id)).toEqual(expect.arrayContaining([a, b]))
    const created = await payload.create({
      collection: 'events',
      data: { name: 'n', slug: uniqueSlug('acc-su') },
      ...asSuper(),
    })
    await payload.update({
      collection: 'events',
      id: created.id,
      data: { name: 'm', slug: uniqueSlug('acc-su2') },
      ...asSuper(),
    })
    await payload.delete({ collection: 'events', id: created.id, ...asSuper() })
  })

  it('super admin deletes an empty event still assigned to an event admin', async () => {
    const doomed = (await createTestEvent(payload, { slug: uniqueSlug('acc-doomed') })).id
    const assigned = await createTestUser(payload, { role: 'event-admin', events: [a, doomed] })
    userIds.push(assigned.id)

    await payload.delete({ collection: 'events', id: doomed, ...asSuper() })

    const after = await payload.findByID({ collection: 'users', id: assigned.id, depth: 0 })
    const tenantIds = (after.tenants ?? []).map((row) =>
      typeof row.tenant === 'object' ? row.tenant?.id : row.tenant,
    )
    expect(tenantIds).toEqual([a])
  })
})
