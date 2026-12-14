import type { Metadata } from 'next'

import { PayloadRedirects } from '@/components/PayloadRedirects'
import configPromise from '@payload-config'
import { getPayload, type RequiredDataFromCollectionSlug } from 'payload'
import { draftMode, headers } from 'next/headers'
import { notFound } from 'next/navigation'
import React, { cache } from 'react'

import { RenderBlocks } from '@/blocks/RenderBlocks'
import { RenderHero } from '@/heros/RenderHero'
import { generateMeta } from '@/utilities/generateMeta'
import { getRequestURL } from '@/utilities/getRequestURL'
import PageClient from './page.client'
import { LivePreviewListener } from '@/components/LivePreviewListener'
import HomePage from '../../../components/FestSite/Home'
import type { Event } from '@/payload-types'
import { getCurrentEvent } from '@/utilities/events/getCurrentEvent'
import { pageDraftOptions } from '@/utilities/events/pageDraftOptions'
import {
  EventSeoMissingError,
  getCachedEventSeo,
  getEventFallbackURL,
} from '@/utilities/events/getEventSettings'

export async function generateStaticParams() {
  const payload = await getPayload({ config: configPromise })
  const pages = await payload.find({
    collection: 'pages',
    draft: false,
    limit: 1000,
    overrideAccess: false,
    pagination: false,
    select: {
      slug: true,
    },
  })

  // Pages are per event, so the same slug can exist in several events.
  const slugs = new Set(
    (pages.docs ?? []).map(({ slug }) => slug).filter((slug) => slug && slug !== 'home'),
  )

  return Array.from(slugs, (slug) => ({ slug }))
}

type Args = {
  params: Promise<{
    slug?: string
  }>
}

export default async function Page({ params: paramsPromise }: Args) {
  const { isEnabled: draft } = await draftMode()
  const { slug = 'home' } = await paramsPromise
  // Decode to support slugs with special characters
  const decodedSlug = decodeURIComponent(slug)
  const url = '/' + decodedSlug

  const event = await getRequestEvent()
  if (!event) notFound()

  const page = await queryPageBySlug({
    slug: decodedSlug,
    tenant: event.id,
  })

  // Built-in fest pages are rendered by the fest site when no CMS page overrides them
  const festSitePages = ['home', 'scores', 'details', 'news']
  if (!page && festSitePages.includes(slug)) {
    return <HomePage />
  }

  if (!page) {
    return <PayloadRedirects url={url} />
  }

  const { hero, layout } = page

  return (
    <article className="pt-16 pb-24">
      <PageClient />
      {/* Allows redirects for valid pages too */}
      <PayloadRedirects disableNotFound url={url} />

      {draft && <LivePreviewListener />}

      <RenderHero {...hero} />
      <RenderBlocks blocks={layout} />
    </article>
  )
}

export async function generateMetadata({ params: paramsPromise }: Args): Promise<Metadata> {
  const { slug = 'home' } = await paramsPromise
  // Decode to support slugs with special characters
  const decodedSlug = decodeURIComponent(slug)
  const event = await getRequestEvent()
  if (!event) return {}

  const page = await queryPageBySlug({
    slug: decodedSlug,
    tenant: event.id,
  })

  // For fest site pages (home, scores, details, news), use the event's SEO document
  const festSitePages = ['home', 'scores', 'details', 'news']
  if (festSitePages.includes(slug)) {
    try {
      const seo = await getCachedEventSeo(event.id, 0)()
      return {
        title: seo.siteName,
        description: seo.siteDescription,
      }
    } catch (error) {
      if (error instanceof EventSeoMissingError) return {}
      throw error
    }
  }

  return generateMeta({ doc: page, baseUrl: await getRequestURL(await headers(), undefined, {
      fallbackURL: await getEventFallbackURL(event.id),
    }),
  })
}

/** The event the current request shows (preview cookie, host or active event). */
const getRequestEvent = cache(async (): Promise<Event | null> => {
  const payload = await getPayload({ config: configPromise })
  return getCurrentEvent({ payload, headers: await headers() })
})

const queryPageBySlug = cache(async ({ slug, tenant }: { slug: string; tenant: Event['id'] }) => {
  const { isEnabled: draftEnabled } = await draftMode()

  const payload = await getPayload({ config: configPromise })

  // Drafts only for a logged-in user who can access this event.
  const user = draftEnabled ? (await payload.auth({ headers: await headers() })).user : null
  const { draft, overrideAccess } = pageDraftOptions({ draftEnabled, user, eventId: tenant })

  const result = await payload.find({
    collection: 'pages',
    draft,
    limit: 1,
    pagination: false,
    overrideAccess,
    where: {
      and: [{ slug: { equals: slug } }, { tenant: { equals: tenant } }],
    },
  })

  return result.docs?.[0] || null
})
