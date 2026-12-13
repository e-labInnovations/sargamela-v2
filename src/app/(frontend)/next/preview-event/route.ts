import { getPayload } from 'payload'

import configPromise from '@payload-config'
import { NextRequest, NextResponse } from 'next/server'

import { EVENT_PREVIEW_COOKIE } from '@/utilities/events/getCurrentEvent'

/** Admin-only: pick which event the public site renders for this browser (`?clear=1` resets). */
export async function GET(req: NextRequest): Promise<Response> {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: req.headers })
  if (!user) return new Response('Unauthorized', { status: 401 })

  const url = new URL(req.url)
  const response = NextResponse.redirect(new URL('/', url.origin))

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
  if (!docs[0]) return new Response('Unknown event', { status: 400 })

  const forwardedProto = req.headers.get('x-forwarded-proto')
  const secure = (forwardedProto ?? url.protocol.replace(':', '')) === 'https'
  response.cookies.set(EVENT_PREVIEW_COOKIE, slug, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure,
  })
  return response
}
