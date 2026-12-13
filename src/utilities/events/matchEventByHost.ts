import type { Event } from '@/payload-types'

type EventId = Event['id']

/** Lowercase, strip port, trailing dot and leading `www.`. Shared by stored domains and request hosts. */
export const normalizeHost = (host: string | null | undefined): string | null => {
  if (typeof host !== 'string') return null
  const normalized = host
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/\.$/, '')
    .replace(/^www\./, '')
  return normalized.length > 0 ? normalized : null
}

export const matchEventByHost = (
  host: string | null,
  events: { id: EventId; domains?: { domain: string }[] | null }[],
): EventId | null => {
  const normalized = normalizeHost(host)
  if (!normalized) return null
  for (const event of events) {
    for (const row of event.domains ?? []) {
      if (normalizeHost(row.domain) === normalized) return event.id
    }
  }
  return null
}
