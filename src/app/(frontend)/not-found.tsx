import { headers } from 'next/headers'
import Link from 'next/link'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import React from 'react'

import { Button } from '@/components/ui/button'
import { getCurrentEvent } from '@/utilities/events/getCurrentEvent'
import { EventSettingsMissingError, getEventSettings } from '@/utilities/events/getEventSettings'

import NoEvent from './no-event'

/** True when the request resolves to an event that has settings. */
const hasCurrentEvent = async (): Promise<boolean> => {
  const payload = await getPayload({ config: configPromise })
  const event = await getCurrentEvent({ payload, headers: await headers() })
  if (!event) return false
  try {
    await getEventSettings(payload, event.id)
    return true
  } catch (error) {
    if (error instanceof EventSettingsMissingError) return false
    throw error
  }
}

/**
 * Rendered for every `notFound()` in the public site. When the cause is "no current event"
 * (pages call `notFound()` for that, so the response is HTTP 404) it shows the no-event
 * message instead of the generic 404.
 */
export default async function NotFound() {
  if (!(await hasCurrentEvent())) return <NoEvent />

  return (
    <div className="container py-28">
      <div className="prose max-w-none">
        <h1 style={{ marginBottom: 0 }}>404</h1>
        <p className="mb-4">This page could not be found.</p>
      </div>
      <Button asChild variant="default">
        <Link href="/">Go home</Link>
      </Button>
    </div>
  )
}
