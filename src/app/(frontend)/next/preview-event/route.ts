import { getPayload } from 'payload'

import configPromise from '@payload-config'
import { NextRequest, NextResponse } from 'next/server'

import { canAccessEvent, isSuperAdmin } from '@/access/roles'
import { getForwardedProto } from '@/utilities/events/forwardedHeaders'
import { EVENT_PREVIEW_COOKIE } from '@/utilities/events/getCurrentEvent'

const EVENT_PREVIEW_MAX_AGE_SECONDS = 60 * 60 * 2

/** Admin-only: pick which event the public site renders for this browser (`?clear=1` resets). */
export async function GET(req: NextRequest): Promise<Response> {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: req.headers })
  if (!user) return new Response('Unauthorized', { status: 401 })

  const url = new URL(req.url)
  const response = new NextResponse(null, { status: 307, headers: { Location: '/' } })

  if (url.searchParams.get('clear') === '1') {
    response.cookies.delete(EVENT_PREVIEW_COOKIE)
    return response
  }

  const slug = url.searchParams.get('event')
  if (!slug) return new Response('Missing event', { status: 400 })

  const { docs } = await payload.find({
    collection: 'events',
    where: { slug: { equals: slug } },
    limit: 1,
    depth: 0,
    pagination: false,
  })
  // Only super admins learn that a slug doesn't exist; for everyone else an unknown event
  // and someone else's event get the same answer.
  if (!docs[0] && isSuperAdmin(user)) return new Response('Unknown event', { status: 400 })
  if (!docs[0] || !canAccessEvent(user, docs[0].id)) {
    return new Response('Forbidden', { status: 403 })
  }

  const secure = (getForwardedProto(req.headers) ?? url.protocol.replace(':', '')) === 'https'
  response.cookies.set(EVENT_PREVIEW_COOKIE, slug, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure,
    maxAge: EVENT_PREVIEW_MAX_AGE_SECONDS,
  })
  return response
}
