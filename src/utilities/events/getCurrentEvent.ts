import type { Payload } from 'payload'

import { canAccessEvent } from '@/access/roles'
import type { Event } from '@/payload-types'

import { getRequestHost } from './forwardedHeaders'
import { getActiveEvent, getEventsWithDomains } from './getEventsCache'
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

export type CurrentEventSource = 'preview' | 'host' | 'active'

export type ResolvedEvent =
  { event: Event; source: CurrentEventSource } | { event: null; source: null }

/**
 * Decides which event a public request shows: admin preview cookie (only for a logged-in user who can access that event),
 * then host match, then the active event, else null. Also reports where the event came from.
 */
export const resolveCurrentEvent = async ({
  payload,
  headers,
}: {
  payload: Payload
  headers: Headers
}): Promise<ResolvedEvent> => {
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
      if (docs[0] && canAccessEvent(user, docs[0].id)) return { event: docs[0], source: 'preview' }
    }
  }

  const host = getRequestHost(headers)
  if (host) {
    const withDomains = await getEventsWithDomains(payload)
    const matchedId = matchEventByHost(host, withDomains)
    const matched = withDomains.find((event) => event.id === matchedId)
    if (matched) return { event: matched, source: 'host' }
  }

  const active = await getActiveEvent(payload)
  return active ? { event: active, source: 'active' } : { event: null, source: null }
}

export const getCurrentEvent = async (args: {
  payload: Payload
  headers: Headers
}): Promise<Event | null> => (await resolveCurrentEvent(args)).event

/** `{ eventName }` when the request shows an event through the admin preview cookie, else null. */
export const getPreviewInfo = async (args: {
  payload: Payload
  headers: Headers
}): Promise<{ eventName: string } | null> => {
  const { event, source } = await resolveCurrentEvent(args)
  return source === 'preview' && event ? { eventName: event.name } : null
}
