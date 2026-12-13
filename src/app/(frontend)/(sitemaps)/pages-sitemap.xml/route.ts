import { getServerSideSitemap } from 'next-sitemap'
import { getPayload } from 'payload'
import config from '@payload-config'
import { unstable_cache } from 'next/cache'

import type { Event } from '@/payload-types'
import { getCurrentEvent } from '@/utilities/events/getCurrentEvent'
import { getEventFallbackURL } from '@/utilities/events/getEventSettings'
import { getRequestURL } from '@/utilities/getRequestURL'

/** Sitemap of one event's published pages on one host; the cache is keyed per event and host. */
const getPagesSitemap = (eventId: Event['id'], siteUrl: string) =>
  unstable_cache(
    async () => {
      const payload = await getPayload({ config })
      const SITE_URL = siteUrl

      const results = await payload.find({
        collection: 'pages',
        overrideAccess: false,
        draft: false,
        depth: 0,
        limit: 1000,
        pagination: false,
        where: {
          and: [{ _status: { equals: 'published' } }, { tenant: { equals: eventId } }],
        },
        select: {
          slug: true,
          updatedAt: true,
        },
      })

      const dateFallback = new Date().toISOString()

      const defaultSitemap = [
        {
          loc: `${SITE_URL}/search`,
          lastmod: dateFallback,
        },
        {
          loc: `${SITE_URL}/posts`,
          lastmod: dateFallback,
        },
      ]

      const sitemap = results.docs
        ? results.docs
            .filter((page) => Boolean(page?.slug))
            .map((page) => {
              return {
                loc: page?.slug === 'home' ? `${SITE_URL}/` : `${SITE_URL}/${page?.slug}`,
                lastmod: page.updatedAt || dateFallback,
              }
            })
        : []

      return [...defaultSitemap, ...sitemap]
    },
    ['pages-sitemap', String(eventId), siteUrl],
    {
      tags: ['pages-sitemap'],
    },
  )

export async function GET(request: Request) {
  const payload = await getPayload({ config })
  const event = await getCurrentEvent({ payload, headers: request.headers })
  // No current event: an empty sitemap rather than another event's pages.
  if (!event) return getServerSideSitemap([])

  const sitemap = await getPagesSitemap(event.id, await getRequestURL(request.headers, payload, {
      fallbackURL: await getEventFallbackURL(event.id),
    }))()

  return getServerSideSitemap(sitemap)
}
