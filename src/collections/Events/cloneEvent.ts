import type { CollectionSlug, PayloadRequest } from 'payload'

import type { Event } from '@/payload-types'

type IdMap = Map<string, string>
type RelationMaps = Partial<Record<CollectionSlug, IdMap>>
type Doc = Record<string, unknown>

/** Never copied: identity, timestamps, and the tenant (set to the new event). */
const DROPPED_ROOT_KEYS = ['id', 'createdAt', 'updatedAt', 'tenant', 'deletedAt']

/** Cloned pages are drafts: no status, version history or publish date carries over. */
const PAGE_OMIT = ['_status', 'version', 'publishedAt']

const isPlainObject = (value: unknown): value is Doc =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isLexicalRoot = (value: Doc): boolean => isPlainObject(value.root) && 'type' in value.root

/**
 * Deep-copies a document value for insertion into another event:
 * - strips nested `id`s (array/block rows) so the database creates new rows; rich text JSON is
 *   left alone because its node ids are part of the content, not table rows;
 * - re-points polymorphic relationships (`{ relationTo, value }`) that target a collection in
 *   `maps` to the cloned document. Targets not in the map are kept as-is (e.g. media).
 */
const transform = (value: unknown, maps: RelationMaps, stripIds: boolean): unknown => {
  if (Array.isArray(value)) return value.map((entry) => transform(entry, maps, stripIds))
  if (!isPlainObject(value)) return value

  const richText = isLexicalRoot(value)
  const result: Doc = {}
  for (const [key, child] of Object.entries(value)) {
    if (stripIds && key === 'id') continue
    result[key] = transform(child, maps, stripIds && !richText)
  }

  const relationTo = result.relationTo
  const target = result.value
  if (typeof relationTo === 'string' && (typeof target === 'string' || typeof target === 'number')) {
    const mapped = maps[relationTo as CollectionSlug]?.get(String(target))
    if (mapped !== undefined) result.value = mapped
  }
  return result
}

const copyData = (doc: Doc, tenant: string, maps: RelationMaps, omit: string[] = []): Doc => {
  const data: Doc = {}
  for (const [key, value] of Object.entries(doc)) {
    if (DROPPED_ROOT_KEYS.includes(key) || omit.includes(key)) continue
    data[key] = transform(value, maps, true)
  }
  data.tenant = tenant
  return data
}

const asId = (value: unknown): string | undefined => {
  if (typeof value === 'string') return value
  if (typeof value === 'number') return String(value)
  if (isPlainObject(value) && 'id' in value) return asId(value.id)
  return undefined
}

/**
 * Creates a new event as a copy of `sourceEventId`: settings, SEO, categories, participants,
 * competition items (results and grades emptied) and pages (as drafts). The new event is never
 * active, never locked and has no domains. Reads only from the source, so locked sources work.
 *
 * Every Local API call passes `req`: the caller owns the transaction (see the clone endpoint)
 * and rolls everything back on failure.
 *
 * Scoped relationships remapped to the new event:
 * - competitionItems.category -> new category
 * - competitionItems.results.{First,Second,Third} and competitionItems.grade[].participant are cleared
 * - pages: any `{ relationTo: 'pages' | 'competitionItems' }` reference (link.reference, archive
 *   selectedDocs) -> the cloned page / item
 * Relationships to shared collections (media, forms) are reused as-is.
 */
export const cloneEvent = async ({
  req,
  sourceEventId,
  name,
  slug,
  description,
}: {
  req: PayloadRequest
  sourceEventId: string
  name: string
  slug: string
  /** Optional admin note for the new event; the source's description is not copied. */
  description?: string | null
}): Promise<Event> => {
  const { payload } = req
  const context = { disableRevalidate: true }

  // Throws a 404 if the source event does not exist.
  await payload.findByID({ collection: 'events', id: sourceEventId, depth: 0, req })

  const event = await payload.create({
    collection: 'events',
    data: { name, slug, description: description || null, isActive: false, locked: false, domains: [] },
    context,
    req,
  })
  const tenant = event.id

  const findAll = async (collection: CollectionSlug, draft = false): Promise<Doc[]> => {
    const { docs } = await payload.find({
      collection,
      where: { tenant: { equals: sourceEventId } },
      pagination: false,
      depth: 0,
      sort: 'createdAt',
      draft,
      req,
    })
    return docs as unknown as Doc[]
  }

  const create = async (collection: CollectionSlug, data: Doc, draft = false): Promise<string> => {
    const created = await payload.create({
      collection,
      data: data as never,
      draft,
      context,
      req,
    })
    return String(created.id)
  }

  // The copied fest name would still name the source event; use the new event's name instead.
  for (const doc of await findAll('eventSettings')) {
    await create('eventSettings', { ...copyData(doc, tenant, {}), festName: name })
  }
  for (const doc of await findAll('eventSeo')) {
    await create('eventSeo', copyData(doc, tenant, {}))
  }

  const categories: IdMap = new Map()
  for (const doc of await findAll('competitionCategories')) {
    // The join field is virtual (computed from competition items).
    const newId = await create(
      'competitionCategories',
      copyData(doc, tenant, {}, ['Competition Items']),
    )
    categories.set(String(doc.id), newId)
  }

  // Participants are cloned for the new year's roster. Nothing else references them once
  // results and grades are cleared, so no id map is needed.
  for (const doc of await findAll('participants')) {
    await create('participants', copyData(doc, tenant, {}))
  }

  const items: IdMap = new Map()
  for (const doc of await findAll('competitionItems')) {
    const data = copyData(doc, tenant, {})
    const oldCategory = asId(doc.category)
    const newCategory = oldCategory === undefined ? undefined : categories.get(oldCategory)
    if (newCategory === undefined) {
      throw new Error(`Competition item "${String(doc.title)}" has no category in the source event`)
    }
    data.category = newCategory
    data.results = { First: null, Second: null, Third: null }
    data.grade = []
    items.set(String(doc.id), await create('competitionItems', data))
  }

  // Pages: drafts only. Pages may link to each other, so first create them all, then re-point
  // page-to-page references once every new page id is known.
  const pageMap: IdMap = new Map()
  const pageDocs = await findAll('pages', true)
  for (const doc of pageDocs) {
    const data = copyData(doc, tenant, { competitionItems: items }, PAGE_OMIT)
    data._status = 'draft'
    pageMap.set(String(doc.id), await create('pages', data, true))
  }
  for (const doc of pageDocs) {
    const maps: RelationMaps = { competitionItems: items, pages: pageMap }
    const first = copyData(doc, tenant, { competitionItems: items }, PAGE_OMIT)
    const final = copyData(doc, tenant, maps, PAGE_OMIT)
    if (JSON.stringify(first) === JSON.stringify(final)) continue
    final._status = 'draft'
    await payload.update({
      collection: 'pages',
      id: pageMap.get(String(doc.id)) as string,
      data: final as never,
      draft: true,
      context,
      req,
    })
  }

  return event
}
