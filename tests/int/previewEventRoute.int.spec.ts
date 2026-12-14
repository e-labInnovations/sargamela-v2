// @vitest-environment node
// jose (JWT signing) rejects jsdom's Uint8Array realm, so this file runs in plain node.
import { getPayload, Payload } from 'payload'
import config from '@/payload.config'
import { NextRequest } from 'next/server'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { GET } from '@/app/(frontend)/next/preview-event/route'
import { EVENT_PREVIEW_COOKIE } from '@/utilities/events/getCurrentEvent'

import { createTestEvent, deleteTestEvent, uniqueSlug } from './helpers/events'
import { createTestUser, deleteTestUser } from './helpers/users'

let payload: Payload
let eventId: string
let userId: string
let token: string
let slug: string

describe('preview-event route', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    slug = uniqueSlug('preview-cookie')
    eventId = (await createTestEvent(payload, { slug })).id
    const email = `${uniqueSlug('admin')}@example.test`
    userId = (
      await payload.create({
        collection: 'users',
        data: { email, password: 'test-password-123', role: 'super-admin' } as never,
      })
    ).id
    token = (
      await payload.login({
        collection: 'users',
        data: { email, password: 'test-password-123' },
      })
    ).token as string
  })

  afterAll(async () => {
    await payload.delete({ collection: 'users', id: userId })
    await deleteTestEvent(payload, eventId)
  })

  it('sets a cookie that expires after two hours', async () => {
    const res = await GET(
      new NextRequest(`http://localhost/next/preview-event?event=${slug}`, {
        headers: { authorization: `JWT ${token}` },
      }),
    )
    expect(res.status).toBe(307)
    const cookie = res.headers.get('set-cookie') ?? ''
    expect(cookie).toContain(`${EVENT_PREVIEW_COOKIE}=${slug}`)
    expect(cookie).toContain(`Max-Age=${60 * 60 * 2}`)
  })

  it('tells a super admin the event is unknown', async () => {
    const res = await GET(
      new NextRequest(`http://localhost/next/preview-event?event=${uniqueSlug('no-such-event')}`, {
        headers: { authorization: `JWT ${token}` },
      }),
    )
    expect(res.status).toBe(400)
  })

  it('rejects anonymous requests', async () => {
    const res = await GET(new NextRequest(`http://localhost/next/preview-event?event=${slug}`))
    expect(res.status).toBe(401)
  })
  it('limits an event admin to previewing their own events', async () => {
    const own = await createTestEvent(payload, { slug: uniqueSlug('preview-own') })
    const email = `${uniqueSlug('ea')}@example.test`
    const user = await createTestUser(payload, { role: 'event-admin', events: [own.id], email })
    try {
      const eaToken = (
        await payload.login({ collection: 'users', data: { email, password: 'test-password-123' } })
      ).token as string
      const request = (eventSlug: string) =>
        new NextRequest(`http://localhost/next/preview-event?event=${eventSlug}`, {
          headers: { authorization: `JWT ${eaToken}` },
        })

      const denied = await GET(request(slug))
      expect(denied.status).toBe(403)
      expect(denied.headers.get('set-cookie')).toBeNull()

      // An unknown slug looks the same as an inaccessible one: no hint which slugs exist.
      const unknown = await GET(request(uniqueSlug('no-such-event')))
      expect(unknown.status).toBe(403)
      expect(await unknown.text()).toBe(await (await GET(request(slug))).text())

      const allowed = await GET(request(own.slug as string))
      expect(allowed.status).toBe(307)
      expect(allowed.headers.get('set-cookie') ?? '').toContain(`${EVENT_PREVIEW_COOKIE}=`)
    } finally {
      await deleteTestUser(payload, user.id)
      await deleteTestEvent(payload, own.id)
    }
  })
})
