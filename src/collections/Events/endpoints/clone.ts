import type { PayloadHandler } from 'payload'
import { commitTransaction, initTransaction, killTransaction } from 'payload'

import type { User } from '@/payload-types'
import { isSuperAdmin } from '@/access/roles'

import { cloneEvent } from '../cloneEvent'

const SLUG_PATTERN = /^[a-z0-9-]+$/
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** `POST /api/events/:id/clone` with `{ name, slug, description? }`. Runs the whole clone in one transaction. */
export const cloneEventHandler: PayloadHandler = async (req) => {
  if (!req.user) return Response.json({ error: 'unauthorized' }, { status: 401 })
  if (!isSuperAdmin(req.user as User)) return Response.json({ error: 'forbidden' }, { status: 403 })

  const sourceEventId = req.routeParams?.id
  if (typeof sourceEventId !== 'string' || sourceEventId === '') {
    return Response.json({ error: 'invalid-event' }, { status: 400 })
  }
  // ids are uuids; anything else cannot exist (and would make Postgres reject the query)
  if (!UUID_PATTERN.test(sourceEventId)) {
    return Response.json({ error: 'not-found' }, { status: 404 })
  }

  let body: unknown
  try {
    body = await req.json?.()
  } catch {
    body = undefined
  }
  const { name, slug, description } = (body ?? {}) as {
    name?: unknown
    slug?: unknown
    description?: unknown
  }
  if (typeof name !== 'string' || name.trim() === '') {
    return Response.json({ error: 'name-required' }, { status: 400 })
  }
  if (typeof slug !== 'string' || !SLUG_PATTERN.test(slug)) {
    return Response.json({ error: 'invalid-slug' }, { status: 400 })
  }
  if (description !== undefined && description !== null && typeof description !== 'string') {
    return Response.json({ error: 'invalid-description' }, { status: 400 })
  }

  const taken = await req.payload.count({
    collection: 'events',
    where: { slug: { equals: slug } },
    req,
  })
  if (taken.totalDocs > 0) return Response.json({ error: 'slug-taken' }, { status: 400 })

  const source = await req.payload.count({
    collection: 'events',
    where: { id: { equals: sourceEventId } },
    req,
  })
  if (source.totalDocs === 0) return Response.json({ error: 'not-found' }, { status: 404 })

  try {
    await initTransaction(req)
    const event = await cloneEvent({
      req,
      sourceEventId,
      name: name.trim(),
      slug,
      description: typeof description === 'string' ? description.trim() : null,
    })
    await commitTransaction(req)
    return Response.json({ id: event.id, slug: event.slug }, { status: 201 })
  } catch (error) {
    await killTransaction(req)
    req.payload.logger.error({ err: error, msg: 'Event clone failed' })
    return Response.json({ error: 'clone-failed' }, { status: 500 })
  }
}
