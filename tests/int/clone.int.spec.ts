import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import config from '@/payload.config'
import type { Event } from '@/payload-types'

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { cloneEvent } from '@/collections/Events/cloneEvent'
import { cloneEventHandler } from '@/collections/Events/endpoints/clone'

import { createTestEvent, deleteTestEvent, seedEventData, uniqueSlug } from './helpers/events'

let payload: Payload
const createdEventIds: string[] = []
const mediaIds: string[] = []

const setLocked = (id: string, locked: boolean) =>
  payload.update({ collection: 'events', id, data: { locked } })

const makeReq = async (user: boolean = true): Promise<PayloadRequest> =>
  createLocalReq(
    { user: user ? ({ id: 'tester', collection: 'users', role: 'super-admin' } as never) : undefined },
    payload,
  )

const callEndpoint = async (
  sourceId: string,
  body: unknown,
  { user = true }: { user?: boolean } = {},
) => {
  const req = await makeReq(user)
  req.routeParams = { id: sourceId }
  req.json = async () => body
  return cloneEventHandler(req)
}

const counts = async () => {
  const result: Record<string, number> = {}
  for (const collection of [
    'events',
    'eventSettings',
    'eventSeo',
    'competitionCategories',
    'participants',
    'competitionItems',
    'pages',
  ] as const) {
    result[collection] = (await payload.count({ collection })).totalDocs
  }
  return result
}

/** Source event: 2 categories, 3 participants, 3 items (one with results + grade), settings, seo, page. */
const seedSource = async (prefix: string, { isActive = false } = {}) => {
  const event = await createTestEvent(payload, { slug: uniqueSlug(prefix), isActive })
  createdEventIds.push(event.id)
  const seeded = await seedEventData(payload, event.id, {
    participants: ['P1', 'P2', 'P3'],
    categories: ['Kids', 'Seniors'],
    items: [
      { title: 'Song', category: 'Kids', type: 'individual' },
      { title: 'Quiz', category: 'Kids', type: 'group' },
      { title: 'Speech', category: 'Seniors', type: 'individual' },
    ],
  })
  await payload.update({
    collection: 'competitionItems',
    id: seeded.items[0].id,
    data: {
      results: { First: seeded.participants[0].id, Second: seeded.participants[1].id },
      grade: [{ participant: seeded.participants[2].id, grade: 'a' }],
    },
  })
  await payload.create({
    collection: 'eventSettings',
    data: {
      tenant: event.id,
      festName: `Fest of ${prefix}`,
      theme: { preset: 'custom', custom: { primary: '#112233' }, defaultMode: 'dark' },
      gradeSystem: [{ key: 'a', grade: 'A', groupPoints: 3, individualPoints: 3 }],
    } as never,
  })
  // ogImage is a required upload; insert a bare media row so no file is written to disk.
  const media = await payload.db.create({
    collection: 'media',
    data: { alt: 'test', filename: `${uniqueSlug('clone')}.png` },
  })
  mediaIds.push(media.id as string)
  await payload.create({
    collection: 'eventSeo',
    data: {
      tenant: event.id,
      siteName: `Seo of ${prefix}`,
      siteDescription: 'desc',
      siteUrl: 'https://example.test',
      ogImage: media.id,
    } as never,
  })
  const home = await payload.create({
    collection: 'pages',
    draft: true,
    data: { tenant: event.id, title: 'Home', slug: 'home', layout: [], _status: 'draft' } as never,
  })
  return { event, ...seeded, home }
}

describe('clone event', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  afterAll(async () => {
    for (const id of createdEventIds) {
      await setLocked(id, false)
      await deleteTestEvent(payload, id)
    }
    for (const id of mediaIds) {
      await payload.db.deleteOne({ collection: 'media', where: { id: { equals: id } } })
    }
  })

  it('clone copies structure without results', async () => {
    const source = await seedSource('clone-src')
    const clone = await cloneEvent({
      req: await makeReq(),
      sourceEventId: source.event.id,
      name: 'Cloned',
      slug: uniqueSlug('clone-dst'),
    })
    createdEventIds.push(clone.id)

    const where = { tenant: { equals: clone.id } }
    const categories = await payload.find({
      collection: 'competitionCategories',
      where,
      pagination: false,
      depth: 0,
    })
    const participants = await payload.find({
      collection: 'participants',
      where,
      pagination: false,
      depth: 0,
    })
    const items = await payload.find({
      collection: 'competitionItems',
      where,
      pagination: false,
      depth: 0,
    })
    expect(categories.totalDocs).toBe(2)
    expect(participants.totalDocs).toBe(3)
    expect(items.totalDocs).toBe(3)

    const newCategoryIds = new Set(categories.docs.map((c) => c.id))
    const oldCategoryIds = new Set(source.categories.map((c) => c.id))
    for (const item of items.docs) {
      expect(newCategoryIds.has(item.category as string)).toBe(true)
      expect(oldCategoryIds.has(item.category as string)).toBe(false)
      expect(item.results?.First ?? null).toBeNull()
      expect(item.results?.Second ?? null).toBeNull()
      expect(item.results?.Third ?? null).toBeNull()
      expect(item.grade ?? []).toEqual([])
    }

    const settings = await payload.find({ collection: 'eventSettings', where, depth: 0 })
    // The fest name follows the new event's name; the rest of the settings are copied.
    expect(settings.docs[0]?.festName).toBe('Cloned')
    expect(settings.docs[0]?.gradeSystem?.[0]?.key).toBe('a')
    expect(settings.docs[0]?.theme?.preset).toBe('custom')
    expect(settings.docs[0]?.theme?.custom?.primary).toBe('#112233')
    expect(settings.docs[0]?.theme?.defaultMode).toBe('dark')
    const seo = await payload.find({ collection: 'eventSeo', where, depth: 0 })
    expect(seo.docs[0]?.siteName).toBe('Seo of clone-src')
    expect(seo.docs[0]?.ogImage).toBe(mediaIds[mediaIds.length - 1])
    const pages = await payload.find({ collection: 'pages', where, draft: true, depth: 0 })
    expect(pages.docs.map((p) => p.slug)).toEqual(['home'])
    expect(pages.docs[0]?._status).toBe('draft')

    // Source untouched.
    const sourceWhere = { tenant: { equals: source.event.id } }
    const sourceItems = await payload.find({
      collection: 'competitionItems',
      where: sourceWhere,
      pagination: false,
      depth: 0,
    })
    expect(sourceItems.totalDocs).toBe(3)
    const song = sourceItems.docs.find((i) => i.title === 'Song')
    expect(song?.results?.First).toBe(source.participants[0].id)
    expect(song?.grade).toHaveLength(1)
    expect(
      (await payload.count({ collection: 'participants', where: sourceWhere })).totalDocs,
    ).toBe(3)
  })

  it('clone from locked event works', async () => {
    const source = await seedSource('clone-locked')
    await setLocked(source.event.id, true)
    const clone = await cloneEvent({
      req: await makeReq(),
      sourceEventId: source.event.id,
      name: 'Cloned locked',
      slug: uniqueSlug('clone-locked-dst'),
    })
    createdEventIds.push(clone.id)
    expect(clone.locked).toBe(false)
    const items = await payload.count({
      collection: 'competitionItems',
      where: { tenant: { equals: clone.id } },
    })
    expect(items.totalDocs).toBe(3)
  })

  it('clone is never active', async () => {
    const source = await seedSource('clone-active', { isActive: true })
    const clone = await cloneEvent({
      req: await makeReq(),
      sourceEventId: source.event.id,
      name: 'Cloned active',
      slug: uniqueSlug('clone-active-dst'),
    })
    createdEventIds.push(clone.id)
    expect(clone.isActive).toBe(false)
    expect(clone.domains ?? []).toEqual([])
    const after = await payload.findByID({ collection: 'events', id: source.event.id })
    expect(after.isActive).toBe(true)
    await payload.update({ collection: 'events', id: source.event.id, data: { isActive: false } })
  })

  it('endpoint clones and returns 201 { id, slug }', async () => {
    const source = await seedSource('clone-endpoint')
    const slug = uniqueSlug('clone-endpoint-dst')
    const res = await callEndpoint(source.event.id, { name: 'Via endpoint', slug })
    expect(res.status).toBe(201)
    const body = (await res.json()) as { id: string; slug: string }
    createdEventIds.push(body.id)
    expect(body.slug).toBe(slug)
    const event: Event = await payload.findByID({ collection: 'events', id: body.id })
    expect(event.name).toBe('Via endpoint')
  })

  it('endpoint stores an optional description, trimmed', async () => {
    const source = await seedSource('clone-desc')
    const withDesc = await callEndpoint(source.event.id, {
      name: 'With description',
      slug: uniqueSlug('clone-desc-a'),
      description: '  Venue: Farook College  ',
    })
    expect(withDesc.status).toBe(201)
    const a = (await withDesc.json()) as { id: string }
    createdEventIds.push(a.id)
    expect((await payload.findByID({ collection: 'events', id: a.id })).description).toBe(
      'Venue: Farook College',
    )

    const without = await callEndpoint(source.event.id, {
      name: 'Without description',
      slug: uniqueSlug('clone-desc-b'),
    })
    const b = (await without.json()) as { id: string }
    createdEventIds.push(b.id)
    expect((await payload.findByID({ collection: 'events', id: b.id })).description ?? null).toBeNull()

    const bad = await callEndpoint(source.event.id, {
      name: 'Bad description',
      slug: uniqueSlug('clone-desc-c'),
      description: 42,
    })
    expect(bad.status).toBe(400)
    expect(((await bad.json()) as { error: string }).error).toBe('invalid-description')
  })

  it('endpoint requires a user', async () => {
    const source = await seedSource('clone-401')
    const before = await counts()
    const res = await callEndpoint(source.event.id, { name: 'x', slug: 'x-1' }, { user: false })
    expect(res.status).toBe(401)
    expect(await counts()).toEqual(before)
  })

  it('endpoint answers 404 for a non-uuid id', async () => {
    const res = await callEndpoint('not-a-uuid', { name: 'x', slug: 'x-2' })
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not-found' })
  })

  it('endpoint rejects missing or malformed fields', async () => {
    const source = await seedSource('clone-400')
    const before = await counts()
    for (const body of [{}, { name: 'x' }, { slug: 'x-1' }, { name: 'x', slug: 'Bad Slug' }]) {
      const res = await callEndpoint(source.event.id, body)
      expect(res.status).toBe(400)
    }
    expect(await counts()).toEqual(before)
  })

  it('clone rejects duplicate slug', async () => {
    const source = await seedSource('clone-dup')
    const before = await counts()
    const res = await callEndpoint(source.event.id, { name: 'Dup', slug: source.event.slug })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'slug-taken' })
    expect(await counts()).toEqual(before)
  })

  it('clone rolls back on failure', async () => {
    const source = await seedSource('clone-rollback')
    const before = await counts()
    expect(before.competitionItems).toBeGreaterThan(0)

    const original = payload.create.bind(payload)
    let itemCreateAttempts = 0
    const spy = vi.spyOn(payload, 'create').mockImplementation((async (args: {
      collection: string
    }) => {
      if (args.collection === 'competitionItems') {
        itemCreateAttempts++
        throw new Error('boom')
      }
      return original(args as never)
    }) as never)
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const slug = uniqueSlug('clone-rollback-dst')
    const res = await callEndpoint(source.event.id, { name: 'Will fail', slug })
    spy.mockRestore()
    errorSpy.mockRestore()

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'clone-failed' })
    expect(itemCreateAttempts).toBe(1)
    expect(await counts()).toEqual(before)
    const events = await payload.find({ collection: 'events', where: { slug: { equals: slug } } })
    expect(events.totalDocs).toBe(0)
  })
})
