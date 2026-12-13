import configPromise from '@payload-config'
import { getPayload, type Payload } from 'payload'

import { getEventsWithDomains } from './events/getEventsCache'
import { getForwardedProto, getRequestHost } from './events/forwardedHeaders'
import { matchEventByHost, normalizeHost } from './events/matchEventByHost'
import { getServerSideURL } from './getURL'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

const isLocalHost = (host: string): boolean => LOCAL_HOSTS.has(host.replace(/:\d+$/, ''))

/**
 * Origin the request came in on (`https://2026.sargamela.elabins.com`), for canonical/OG/sitemap
 * URLs. The host header is client-controlled, so it is only used when it is the configured
 * server host or one of an event's domains; anything else falls back to `getServerSideURL()`.
 */
export const getRequestURL = async (headers: Headers, payload?: Payload): Promise<string> => {
  const fallback = getServerSideURL()
  const rawHost = getRequestHost(headers)
  const normalized = normalizeHost(rawHost)
  if (!rawHost || !normalized) return fallback

  let known = false
  try {
    known = normalizeHost(new URL(fallback).host) === normalized
  } catch {
    // unparseable server URL: rely on event domains only
  }
  if (!known) {
    const events = await getEventsWithDomains(
      payload ?? (await getPayload({ config: configPromise })),
    )
    known = matchEventByHost(normalized, events) !== null
  }
  if (!known) return fallback

  const forwarded = getForwardedProto(headers)
  const proto =
    forwarded === 'http' || forwarded === 'https'
      ? forwarded
      : isLocalHost(rawHost.toLowerCase())
        ? 'http'
        : 'https'
  // Keep the port for local hosts so dev URLs stay reachable.
  const authority = isLocalHost(rawHost.toLowerCase()) ? rawHost.toLowerCase() : normalized
  return `${proto}://${authority}`
}
