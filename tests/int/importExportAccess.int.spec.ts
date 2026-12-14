// @vitest-environment node
import { getPayload, type Payload } from 'payload'
import config from '@/payload.config'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { User } from '@/payload-types'

import { createTestEvent, deleteTestEvent, uniqueSlug } from './helpers/events'
import { createTestUser, deleteTestUser } from './helpers/users'

let payload: Payload

/**
 * Saved exports and uploaded import files are not tied to an event and the plugin does not
 * record who created them, so only super admins may read or delete them.
 */
describe('import-export documents access', () => {
  let eventId: string
  let superAdmin: User
  let eventAdmin: User
  let exportId: string
  let importId: string

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    eventId = (await createTestEvent(payload, { slug: uniqueSlug('iea') })).id
    // Re-read so the user carries `collection: 'users'`, as on a real request.
    const created = await createTestUser(payload, { role: 'super-admin' })
    superAdmin = await payload.findByID({ collection: 'users', id: created.id })
    eventAdmin = await createTestUser(payload, { role: 'event-admin', events: [eventId] })

    // Stored as already processed so the sync import hook does not run on it.
    const csv = 'name\nSuper Imported\n'
    importId = (
      await payload.create({
        collection: 'imports',
        data: { collectionSlug: 'participants', importMode: 'create', status: 'completed' },
        file: { data: Buffer.from(csv), mimetype: 'text/csv', name: `${uniqueSlug('i')}.csv`, size: csv.length },
      })
    ).id
    exportId = (
      await payload.create({
        collection: 'exports',
        data: { name: uniqueSlug('exp'), collectionSlug: 'participants', format: 'csv' },
        req: { user: superAdmin } as never,
        user: superAdmin,
        overrideAccess: false,
      })
    ).id
  })

  afterAll(async () => {
    await payload.delete({ collection: 'exports', where: { id: { equals: exportId } } })
    await payload.delete({ collection: 'imports', where: { id: { equals: importId } } })
    await deleteTestUser(payload, eventAdmin.id)
    await deleteTestUser(payload, superAdmin.id)
    await payload.delete({ collection: 'participants', where: { tenant: { equals: eventId } } })
    await deleteTestEvent(payload, eventId)
  })

  const asAdmin = () => ({ user: eventAdmin, overrideAccess: false as const })

  for (const collection of ['exports', 'imports'] as const) {
    const id = () => (collection === 'exports' ? exportId : importId)

    it(`event admin cannot read a super admin's ${collection} doc`, async () => {
      await expect(payload.findByID({ collection, id: id(), ...asAdmin() })).rejects.toThrow()
      await expect(payload.find({ collection, ...asAdmin() })).rejects.toThrow()
    })

    it(`event admin cannot delete a super admin's ${collection} doc`, async () => {
      await expect(payload.delete({ collection, id: id(), ...asAdmin() })).rejects.toThrow()
      const still = await payload.findByID({ collection, id: id(), depth: 0 })
      expect(still.id).toBe(id())
    })

    it(`super admin can read ${collection} docs`, async () => {
      const doc = await payload.findByID({ collection, id: id(), user: superAdmin, overrideAccess: false })
      expect(doc.id).toBe(id())
    })
  }
})
