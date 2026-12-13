import { ValidationError, type CollectionBeforeValidateHook } from 'payload'

import type { Event } from '@/payload-types'
import { normalizeHost } from '@/utilities/events/matchEventByHost'

/**
 * Normalizes every domain (same rules as request hosts) and rejects a domain that is repeated in this event or
 * already claimed by another event.
 */
export const normalizeDomains: CollectionBeforeValidateHook<Event> = async ({
  data,
  req,
  originalDoc,
}) => {
  if (!data?.domains) return data

  data.domains = data.domains.map((row) => ({
    ...row,
    domain: typeof row?.domain === 'string' ? (normalizeHost(row.domain) ?? '') : row?.domain,
  }))

  const domains = data.domains
    .map((row) => row.domain)
    .filter((domain): domain is string => typeof domain === 'string' && domain.length > 0)
  if (domains.length === 0) return data

  const errors: { message: string; path: string }[] = []
  const seen = new Set<string>()
  domains.forEach((domain, index) => {
    if (seen.has(domain)) {
      errors.push({
        message: `Domain "${domain}" is listed twice.`,
        path: `domains.${index}.domain`,
      })
    }
    seen.add(domain)
  })

  const currentId = originalDoc?.id
  const { docs: clashes } = await req.payload.find({
    collection: 'events',
    where: {
      and: [
        { 'domains.domain': { in: [...seen] } },
        ...(currentId !== undefined ? [{ id: { not_equals: currentId } }] : []),
      ],
    },
    depth: 0,
    limit: 0,
    pagination: false,
    req,
  })

  const taken = new Map<string, string>()
  for (const other of clashes) {
    for (const row of other.domains ?? []) {
      if (row.domain) taken.set(row.domain, other.name)
    }
  }
  domains.forEach((domain, index) => {
    const owner = taken.get(domain)
    if (owner) {
      errors.push({
        message: `Domain "${domain}" is already used by event "${owner}".`,
        path: `domains.${index}.domain`,
      })
    }
  })

  if (errors.length > 0) {
    throw new ValidationError({ collection: 'events', errors, req })
  }

  return data
}
