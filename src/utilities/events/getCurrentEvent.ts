import type { Payload } from 'payload'

import type { Event } from '@/payload-types'

import { matchEventByHost } from './matchEventByHost'

export const EVENT_PREVIEW_COOKIE = 'sargamela-event-preview'

const readCookie = (headers: Headers, name: string): string | null => {
  const raw = headers.get('cookie')
  if (!raw) return null
  for (const part of raw.split(';')) {
    const index = part.indexOf('=')
    if (index === -1) continue
    if (part.slice(0, index).trim() !== name) continue
    const value = part.slice(index + 1).trim()
    try {
      return decodeURIComponent(value)
    } catch {
      return value
    }
  }
  return null
}

/**
 * Decides which event a public request shows: admin preview cookie (only for a logged-in user),
 * then host match, then the active event, else null.
 */
export const getCurrentEvent = async ({
  payload,
  headers,
}: {
  payload: Payload
  headers: Headers
}): Promise<Event | null> => {
  const previewSlug = readCookie(headers, EVENT_PREVIEW_COOKIE)
  if (previewSlug) {
    const { user } = await payload.auth({ headers })
    if (user) {
      const { docs } = await payload.find({
        collection: 'events',
        where: { slug: { equals: previewSlug } },
        limit: 1,
        depth: 0,
        pagination: false,
      })
      if (docs[0]) return docs[0]
    }
  }

  const host = headers.get('x-forwarded-host') ?? headers.get('host')
  if (host) {
    const { docs: withDomains } = await payload.find({
      collection: 'events',
      where: { 'domains.domain': { exists: true } },
      limit: 0,
      depth: 0,
      pagination: false,
    })
    const matchedId = matchEventByHost(host, withDomains)
    const matched = withDomains.find((event) => event.id === matchedId)
    if (matched) return matched
  }

  const { docs: active } = await payload.find({
    collection: 'events',
    where: { isActive: { equals: true } },
    limit: 1,
    depth: 0,
    pagination: false,
  })
  return active[0] ?? null
}
