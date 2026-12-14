import { GeistMono } from 'geist/font/mono'
import { GeistSans } from 'geist/font/sans'
import { headers } from 'next/headers'
import { Anek_Malayalam, Noto_Sans_Malayalam, Oswald, Roboto_Condensed } from 'next/font/google'
import configPromise from '@payload-config'
import { getPayload } from 'payload'

import type { EventSetting } from '@/payload-types'
import { Providers } from '@/providers'
import { buildThemeCss } from '@/themes/buildThemeCss'
import { resolveTheme } from '@/themes/presets'
import { resolveCurrentEvent } from '@/utilities/events/getCurrentEvent'
import {
  EventSettingsMissingError,
  getCachedEventSettings,
} from '@/utilities/events/getEventSettings'
import { cn } from '@/utilities/ui'
import '../(frontend)/globals.css'
import './live.css'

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

/** The current event's theme settings, or null (no event / no settings: classic). */
const getLiveTheme = async (): Promise<EventSetting['theme'] | null> => {
  // headers() first: it makes /live render per request, so `next build` (no database) never
  // reaches getPayload.
  const requestHeaders = await headers()
  const payload = await getPayload({ config: configPromise })
  const { event } = await resolveCurrentEvent({ payload, headers: requestHeaders })
  if (!event) return null
  try {
    return (await getCachedEventSettings(event.id, 0)()).theme ?? null
  } catch (error) {
    if (error instanceof EventSettingsMissingError) return null
    throw error
  }
}

/**
 * The live screen always draws its own dark surfaces, so it uses the theme's light token set
 * (the event's brand colours as picked) and never the visitor colour toggle. live.css maps the
 * broadcast colours (news-red / news-dark / news-gold) onto those tokens.
 */
export default async function LiveLayout({ children }: { children: React.ReactNode }) {
  const theme = resolveTheme(await getLiveTheme())

  return (
    <html
      lang="en"
      data-theme="light"
      data-fest-theme={theme.id}
      suppressHydrationWarning
      className={cn(
        'live-root',
        GeistSans.variable,
        GeistMono.variable,
        oswald.variable,
        robotoCondensed.variable,
        anekMalayalam.variable,
        notoSansMalayalam.variable,
      )}
    >
      <head>
        <style id="fest-theme" dangerouslySetInnerHTML={{ __html: buildThemeCss(theme) }} />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
