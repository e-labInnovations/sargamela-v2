import configPromise from '@payload-config'
import { getPayload, type Payload } from 'payload'

import { getEventsWithDomains } from './events/getEventsCache'
import { getForwardedProto, getRequestHost } from './events/forwardedHeaders'
import { matchEventByHost, normalizeHost } from './events/matchEventByHost'
import { getServerSideURL } from './getURL'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

const isLocalHost = (host: string): boolean => LOCAL_HOSTS.has(host.replace(/:\d+$/, ''))

/** Origin of a valid http(s) URL, else null. */
export const normalizeFallbackURL = (value?: string | null): string | null => {
  if (!value) return null
  try {
    const url = new URL(value.trim())
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null
  } catch {
    return null
  }
}

/**
 * Origin the request came in on (`https://2026.sargamela.elabins.com`), for canonical/OG/sitemap
 * URLs. The host header is client-controlled, so it is only used when it is the configured
 * server host or one of an event's domains; anything else falls back to `options.fallbackURL`
 * (the current event's `eventSeo.siteUrl`, when it is a valid http(s) URL) and then to
 * `getServerSideURL()`.
 */
export const getRequestURL = async (
  headers: Headers,
  payload?: Payload,
  options: { fallbackURL?: string | null } = {},
): Promise<string> => {
  const serverURL = getServerSideURL()
  const fallback = normalizeFallbackURL(options.fallbackURL) ?? serverURL
  const rawHost = getRequestHost(headers)
  const normalized = normalizeHost(rawHost)
  if (!rawHost || !normalized) return fallback

  let known = false
  try {
    known = normalizeHost(new URL(serverURL).host) === normalized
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
