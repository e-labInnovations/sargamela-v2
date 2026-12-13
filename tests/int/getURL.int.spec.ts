// @vitest-environment node
import { getPayload, Payload } from 'payload'
import config from '@/payload.config'

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import { getRequestHost, getForwardedProto } from '@/utilities/events/forwardedHeaders'
import { getCurrentEvent } from '@/utilities/events/getCurrentEvent'
import { getRequestURL } from '@/utilities/getRequestURL'

import { createTestEvent, deleteTestEvent, uniqueSlug } from './helpers/events'

let payload: Payload
const createdEventIds: string[] = []
const originalServerUrl = process.env.NEXT_PUBLIC_SERVER_URL

describe('getRequestURL', () => {
  const knownHost = `${uniqueSlug('url')}.example.test`

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    const event = await createTestEvent(payload, {
      slug: uniqueSlug('url-event'),
      domains: [knownHost, '2026.sargamela.elabins.com'],
    })
    createdEventIds.push(event.id)
  })

  afterEach(() => {
    process.env.NEXT_PUBLIC_SERVER_URL = originalServerUrl
  })

  afterAll(async () => {
    for (const id of createdEventIds) await deleteTestEvent(payload, id)
  })

  it('uses forwarded host', async () => {
    const url = await getRequestURL(
      new Headers({
        'x-forwarded-host': '2026.sargamela.elabins.com',
        'x-forwarded-proto': 'https',
      }),
      payload,
    )
    expect(url).toBe('https://2026.sargamela.elabins.com')
  })

  it('uses the plain host header and defaults to https', async () => {
    expect(await getRequestURL(new Headers({ host: `${knownHost}:443` }), payload)).toBe(
      `https://${knownHost}`,
    )
  })

  it('falls back to the server URL for unknown hosts and missing hosts', async () => {
    process.env.NEXT_PUBLIC_SERVER_URL = 'https://sargamela.elabins.com'
    expect(await getRequestURL(new Headers({ host: 'evil.example.net' }), payload)).toBe(
      'https://sargamela.elabins.com',
    )
    expect(await getRequestURL(new Headers(), payload)).toBe('https://sargamela.elabins.com')
  })

  it('falls back to the event siteUrl before the server URL for unknown hosts', async () => {
    process.env.NEXT_PUBLIC_SERVER_URL = 'http://localhost:3000'
    const unknown = new Headers({ host: 'evil.example.net' })
    expect(
      await getRequestURL(unknown, payload, { fallbackURL: 'https://sargamela.elabins.com/path' }),
    ).toBe('https://sargamela.elabins.com')
    // invalid or non-http(s) values are ignored
    expect(await getRequestURL(unknown, payload, { fallbackURL: 'javascript:alert(1)' })).toBe(
      'http://localhost:3000',
    )
    expect(await getRequestURL(unknown, payload, { fallbackURL: 'not a url' })).toBe(
      'http://localhost:3000',
    )
    // a trusted host still wins over the fallback
    expect(
      await getRequestURL(new Headers({ host: knownHost }), payload, {
        fallbackURL: 'https://sargamela.elabins.com',
      }),
    ).toBe(`https://${knownHost}`)
  })

  it('accepts the server URL host without an event domain', async () => {
    process.env.NEXT_PUBLIC_SERVER_URL = 'https://sargamela.elabins.com'
    expect(
      await getRequestURL(
        new Headers({ 'x-forwarded-host': 'sargamela.elabins.com', 'x-forwarded-proto': 'https' }),
        payload,
      ),
    ).toBe('https://sargamela.elabins.com')
  })

  it('takes the first entry of comma separated forwarded headers', async () => {
    const headers = new Headers({
      'x-forwarded-host': ` ${knownHost} , proxy.internal`,
      'x-forwarded-proto': 'http, https',
    })
    expect(getRequestHost(headers)).toBe(knownHost)
    expect(getForwardedProto(headers)).toBe('http')
    expect(await getRequestURL(headers, payload)).toBe(`http://${knownHost}`)
  })

  it('ignores an invalid forwarded proto', async () => {
    const headers = new Headers({ host: knownHost, 'x-forwarded-proto': 'javascript' })
    expect(await getRequestURL(headers, payload)).toBe(`https://${knownHost}`)
  })

  it('uses http for localhost when it is the server host', async () => {
    process.env.NEXT_PUBLIC_SERVER_URL = 'http://localhost:3000'
    expect(await getRequestURL(new Headers({ host: 'localhost:3000' }), payload)).toBe(
      'http://localhost:3000',
    )
  })

  it('getCurrentEvent uses the first forwarded host entry', async () => {
    const event = await getCurrentEvent({
      payload,
      headers: new Headers({ 'x-forwarded-host': `${knownHost}, other.internal` }),
    })
    expect(event?.id).toBe(createdEventIds[0])
  })
})
