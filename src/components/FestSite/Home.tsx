import { headers } from 'next/headers'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { notFound } from 'next/navigation'
import React from 'react'

import type { EventSetting } from '@/payload-types'
import { getCurrentEvent } from '@/utilities/events/getCurrentEvent'
import {
  EventSettingsMissingError,
  getCachedEventSettings,
} from '@/utilities/events/getEventSettings'
import HomeClient from './Home.client'

/**
 * Server Component wrapper for the Home page
 *
 * Strategy:
 * - Fetch the current event's settings server-side for initial page load (fast first render)
 * - HomeClient then uses settings from Fest API for live updates
 * - This provides optimal UX: fast initial load + auto-refresh
 *
 * No current event (or an event without settings) renders the 404 / no-event page.
 */
export default async function HomePage() {
  const payload = await getPayload({ config: configPromise })
  const event = await getCurrentEvent({ payload, headers: await headers() })
  if (!event) notFound()

  let settings: EventSetting
  try {
    settings = await getCachedEventSettings(event.id, 2)()
  } catch (error) {
    if (error instanceof EventSettingsMissingError) notFound()
    throw error
  }

  return <HomeClient initialSettings={settings} />
}
