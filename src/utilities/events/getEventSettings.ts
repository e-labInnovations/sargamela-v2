import type { Payload, PayloadRequest } from 'payload'

import configPromise from '@payload-config'
import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'

import type { Event, EventSeo, EventSetting } from '@/payload-types'

type EventId = Event['id']

export class EventSettingsMissingError extends Error {
  constructor(eventId: EventId) {
    super(`Event ${eventId} has no settings document`)
    this.name = 'EventSettingsMissingError'
  }
}

export class EventSeoMissingError extends Error {
  constructor(eventId: EventId) {
    super(`Event ${eventId} has no SEO document`)
    this.name = 'EventSeoMissingError'
  }
}

export const getEventSettings = async (
  payload: Payload,
  eventId: EventId,
  depth = 0,
  req?: PayloadRequest,
): Promise<EventSetting> => {
  const { docs } = await payload.find({
    collection: 'eventSettings',
    req,
    where: { tenant: { equals: eventId } },
    limit: 1,
    depth,
    pagination: false,
  })
  const doc = docs[0]
  if (!doc) throw new EventSettingsMissingError(eventId)
  return doc
}

export const getEventSeo = async (
  payload: Payload,
  eventId: EventId,
  depth = 0,
): Promise<EventSeo> => {
  const { docs } = await payload.find({
    collection: 'eventSeo',
    where: { tenant: { equals: eventId } },
    limit: 1,
    depth,
    pagination: false,
  })
  const doc = docs[0]
  if (!doc) throw new EventSeoMissingError(eventId)
  return doc
}

/** Cached reader, invalidated by the `event_<id>_settings` tag. */
export const getCachedEventSettings = (eventId: EventId, depth = 0) =>
  unstable_cache(
    async () => getEventSettings(await getPayload({ config: configPromise }), eventId, depth),
    ['eventSettings', String(eventId), String(depth)],
    { tags: [`event_${eventId}_settings`], revalidate: 60 },
  )

/** Cached reader, invalidated by the `event_<id>_seo` tag. */
export const getCachedEventSeo = (eventId: EventId, depth = 0) =>
  unstable_cache(
    async () => getEventSeo(await getPayload({ config: configPromise }), eventId, depth),
    ['eventSeo', String(eventId), String(depth)],
    { tags: [`event_${eventId}_seo`], revalidate: 60 },
  )

/** The event's `siteUrl` for use as a canonical/OG fallback; null when there is no SEO document. */
export const getEventFallbackURL = async (eventId: EventId): Promise<string | null> => {
  try {
    return (await getCachedEventSeo(eventId, 0)()).siteUrl ?? null
  } catch (error) {
    if (error instanceof EventSeoMissingError) return null
    throw error
  }
}
