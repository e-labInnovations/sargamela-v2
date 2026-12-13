import type { Metadata } from 'next'

import { cn } from '@/utilities/ui'
import { GeistMono } from 'geist/font/mono'
import { GeistSans } from 'geist/font/sans'
import { Anek_Malayalam, Noto_Sans_Malayalam, Oswald, Roboto_Condensed } from 'next/font/google'
import React, { cache } from 'react'

import { AdminBar } from '@/components/AdminBar'
import { Providers } from '@/providers'
import { InitTheme } from '@/providers/Theme/InitTheme'
import { mergeOpenGraph } from '@/utilities/mergeOpenGraph'
import { draftMode, headers } from 'next/headers'

import './globals.css'
import { getRequestURL } from '@/utilities/getRequestURL'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { getMediaUrl } from '@/utilities/getMediaUrl'
import type { EventSeo, Media as MediaType } from '@/payload-types'
import { resolveCurrentEvent } from '@/utilities/events/getCurrentEvent'
import { PreviewBar } from '@/components/PreviewBar'
import { EventSeoMissingError, getCachedEventSeo } from '@/utilities/events/getEventSettings'

// Configure Google Fonts
const oswald = Oswald({
  subsets: ['latin'],
  weight: ['300', '400', '500', '700'],
  variable: '--font-oswald',
  display: 'swap',
})

const robotoCondensed = Roboto_Condensed({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--font-roboto-condensed',
  display: 'swap',
})

const anekMalayalam = Anek_Malayalam({
  subsets: ['latin', 'malayalam'],
  variable: '--font-anek-malayalam',
  display: 'swap',
})

const notoSansMalayalam = Noto_Sans_Malayalam({
  subsets: ['latin', 'malayalam'],
  variable: '--font-noto-sans-malayalam',
  display: 'swap',
})

/**
 * SEO document of the current event, or null when there is no current event / the event has
 * no SEO document (the page then renders the no-event message). Deduped per request.
 */
const getRequestEventSeo = cache(
  async (): Promise<{ seo: EventSeo | null; previewEventName: string | null }> => {
    const payload = await getPayload({ config: configPromise })
    const { event, source } = await resolveCurrentEvent({ payload, headers: await headers() })
    if (!event) return { seo: null, previewEventName: null }
    const previewEventName = source === 'preview' ? event.name : null
    try {
      return { seo: await getCachedEventSeo(event.id, 1)(), previewEventName }
    } catch (error) {
      if (error instanceof EventSeoMissingError) return { seo: null, previewEventName }
      throw error
    }
  },
)

const getSEOData = async (): Promise<EventSeo | null> => (await getRequestEventSeo()).seo

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { isEnabled } = await draftMode()
  const { seo, previewEventName } = await getRequestEventSeo()

  return (
    <html
      className={cn(
        GeistSans.variable,
        GeistMono.variable,
        oswald.variable,
        robotoCondensed.variable,
        anekMalayalam.variable,
        notoSansMalayalam.variable,
      )}
      lang="en"
      suppressHydrationWarning
    >
      <head>
        <InitTheme />
        {/* Favicon */}
        {seo?.favicon ? (
          <link
            href={getMediaUrl((seo.favicon as MediaType).url)}
            rel="icon"
            type={(seo.favicon as MediaType).mimeType || 'image/x-icon'}
          />
        ) : (
          <link href="/favicon.ico" rel="icon" sizes="32x32" />
        )}
        {seo?.faviconSvg && (
          <link
            href={getMediaUrl((seo.faviconSvg as MediaType).url)}
            rel="icon"
            type="image/svg+xml"
          />
        )}
        {/* Apple Touch Icon */}
        {seo?.appleTouchIcon ? (
          <link rel="apple-touch-icon" href={getMediaUrl((seo.appleTouchIcon as MediaType).url)} />
        ) : (
          <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        )}
        {/* Theme Color */}
        {seo?.themeColor && <meta name="theme-color" content={seo.themeColor} />}
        {/* Google Site Verification */}
        {seo?.googleSiteVerification && (
          <meta name="google-site-verification" content={seo.googleSiteVerification} />
        )}
        {/* Keywords */}
        {seo?.siteKeywords && <meta name="keywords" content={seo.siteKeywords} />}
        {/* Custom Head Scripts */}
        {seo?.customHeadScripts && (
          <div dangerouslySetInnerHTML={{ __html: seo.customHeadScripts }} />
        )}
      </head>
      <body>
        <Providers>
          <AdminBar
            adminBarProps={{
              preview: isEnabled,
            }}
          />
          {previewEventName && <PreviewBar eventName={previewEventName} />}
          {children}
        </Providers>
      </body>
    </html>
  )
}

export async function generateMetadata(): Promise<Metadata> {
  const seo = await getSEOData()
  const baseUrl = await getRequestURL(await headers(), undefined, { fallbackURL: seo?.siteUrl })

  if (!seo) {
    return {
      metadataBase: new URL(baseUrl),
      title: 'Sargamela',
      openGraph: mergeOpenGraph({ images: [{ url: `${baseUrl}/og-image.webp` }] }),
    }
  }

  // Get OG image URL - prefer the og-optimized size
  let ogImage = `${baseUrl}/og-image.webp`
  if (seo.ogImage && typeof seo.ogImage === 'object') {
    const ogImageObj = seo.ogImage as MediaType
    // Use the og-optimized size if available, otherwise use the original
    const imageUrl = ogImageObj.sizes?.og?.url || ogImageObj.url
    if (imageUrl) ogImage = /^https?:\/\//.test(imageUrl) ? imageUrl : `${baseUrl}${imageUrl}`
  }

  return {
    metadataBase: new URL(baseUrl),
    title: {
      default: seo.siteName,
      template: `%s | ${seo.siteName}`,
    },
    description: seo.siteDescription,
    robots: seo.robots ? seo.robots.join(', ') : 'index, follow',
    openGraph: mergeOpenGraph({
      title: seo.ogTitle || seo.siteName,
      description: seo.ogDescription || seo.siteDescription,
      url: baseUrl,
      images: [
        {
          url: ogImage,
        },
      ],
    }),
    twitter: {
      card: (seo.twitterCard as 'summary' | 'summary_large_image') || 'summary_large_image',
      creator: seo.twitterHandle ? `@${seo.twitterHandle}` : undefined,
      site: seo.twitterSite ? `@${seo.twitterSite}` : undefined,
      title: seo.ogTitle || seo.siteName,
      description: seo.ogDescription || seo.siteDescription,
      images: ogImage ? [ogImage] : undefined,
    },
  }
}
