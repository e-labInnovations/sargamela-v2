// @vitest-environment node
import { getPayload, Payload } from 'payload'
import config from '@/payload.config'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { createTestEvent, deleteTestEvent, uniqueSlug } from './helpers/events'

let payload: Payload
let userId: string
const createdEventIds: string[] = []

/** Runs an import-export CSV import the way the admin does: one upload request carrying the
 *  user and the `payload-tenant` cookie of the event picked in the admin. */
const importCsv = async (eventId: string, csv: string) => {
  const user = await payload.findByID({ collection: 'users', id: userId })
  return payload.create({
    collection: 'imports',
    data: { collectionSlug: 'participants', importMode: 'create' },
    file: { data: Buffer.from(csv), mimetype: 'text/csv', name: `${uniqueSlug('p')}.csv`, size: csv.length },
    req: { headers: new Headers({ cookie: `payload-tenant=${eventId}` }), user } as never,
    user,
    overrideAccess: false,
  })
}

describe('bulk import (import-export plugin)', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    const users = await payload.find({ collection: 'users', limit: 1 })
    if (users.docs[0]) {
      userId = users.docs[0].id
    } else {
      const created = await payload.create({
        collection: 'users',
        data: { email: `import-${uniqueSlug('u')}@example.com`, password: 'test-password-1', role: 'super-admin' },
      })
      userId = created.id
    }
  })

  afterAll(async () => {
    for (const id of createdEventIds) {
      await payload.update({ collection: 'events', id, data: { locked: false } })
      await payload.delete({ collection: 'participants', where: { tenant: { equals: id } } })
      await deleteTestEvent(payload, id)
    }
  })

  it('imported rows land in the event selected by the cookie', async () => {
    const a = await createTestEvent(payload, { slug: uniqueSlug('imp-a') })
    const b = await createTestEvent(payload, { slug: uniqueSlug('imp-b') })
    createdEventIds.push(a.id, b.id)

    await importCsv(b.id, 'name\nImported One\nImported Two\n')

    const inB = await payload.find({ collection: 'participants', where: { tenant: { equals: b.id } }, limit: 10 })
    const inA = await payload.find({ collection: 'participants', where: { tenant: { equals: a.id } }, limit: 10 })
    expect(inB.docs.map((d) => d.name).sort()).toEqual(['Imported One', 'Imported Two'])
    expect(inA.totalDocs).toBe(0)
  })

  it('imports into a locked event are rejected', async () => {
    const event = await createTestEvent(payload, { slug: uniqueSlug('imp-lock'), locked: true })
    createdEventIds.push(event.id)

    const job = await importCsv(event.id, 'name\nShould Not Land\n')
    // The plugin records per-row failures on the import doc instead of throwing.
    const summary = JSON.stringify(
      (await payload.findByID({ collection: 'imports', id: job.id })).summary ?? job.summary ?? {},
    )
    expect(summary).toMatch(/locked/i)

    const rows = await payload.find({ collection: 'participants', where: { tenant: { equals: event.id } } })
    expect(rows.totalDocs).toBe(0)
  })
})
