// @vitest-environment node
// jose (JWT signing) rejects jsdom's Uint8Array realm, so this file runs in plain node.
import { getPayload, Payload } from 'payload'
import config from '@/payload.config'
import { NextRequest } from 'next/server'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { GET } from '@/app/(frontend)/next/preview-event/route'
import { EVENT_PREVIEW_COOKIE } from '@/utilities/events/getCurrentEvent'

import { createTestEvent, deleteTestEvent, uniqueSlug } from './helpers/events'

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

  it('rejects anonymous requests', async () => {
    const res = await GET(new NextRequest(`http://localhost/next/preview-event?event=${slug}`))
    expect(res.status).toBe(401)
  })
})
