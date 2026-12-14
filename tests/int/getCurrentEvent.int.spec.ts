// @vitest-environment node
// jose (JWT signing) rejects jsdom's Uint8Array realm, so this file runs in plain node.
import { getPayload, Payload } from 'payload'
import config from '@/payload.config'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { getCurrentEvent, resolveCurrentEvent } from '@/utilities/events/getCurrentEvent'
import { matchEventByHost, normalizeHost } from '@/utilities/events/matchEventByHost'

import { createTestEvent, deleteTestEvent, uniqueSlug } from './helpers/events'
import { createTestUser, deleteTestUser } from './helpers/users'

let payload: Payload
const createdEventIds: string[] = []

describe('getCurrentEvent', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
  })

  afterAll(async () => {
    for (const id of createdEventIds) {
      await deleteTestEvent(payload, id)
    }
  })

  it('matchEventByHost normalizes host', () => {
    const events = [{ id: 'e1', domains: [{ domain: '2026.sargamela.elabins.com' }] }]
    for (const host of [
      '2026.Sargamela.elabins.com:443',
      '2026.sargamela.elabins.com.',
      'www.2026.sargamela.elabins.com',
    ]) {
      expect(matchEventByHost(host, events)).toBe('e1')
    }
    expect(matchEventByHost('sargamela.elabins.com', events)).toBeNull()
    expect(matchEventByHost(null, events)).toBeNull()
    expect(normalizeHost('WWW.Example.com.:8080')).toBe('example.com')
  })

  it('matches by host, falls back to active event, then null', async () => {
    const domain = `${uniqueSlug('h')}.example.test`
    const active = await createTestEvent(payload, {
      slug: uniqueSlug('cur-active'),
      isActive: true,
    })
    createdEventIds.push(active.id)
    const hosted = await createTestEvent(payload, {
      slug: uniqueSlug('cur-host'),
      domains: [domain],
    })
    createdEventIds.push(hosted.id)

    const byHost = await getCurrentEvent({ payload, headers: new Headers({ host: domain }) })
    expect(byHost?.id).toBe(hosted.id)

    const fallback = await getCurrentEvent({
      payload,
      headers: new Headers({ host: 'unknown.example.test' }),
    })
    expect(fallback?.id).toBe(active.id)

    await payload.update({ collection: 'events', id: active.id, data: { isActive: false } })
    const none = await getCurrentEvent({
      payload,
      headers: new Headers({ host: 'unknown.example.test' }),
    })
    expect(none).toBeNull()
  })

  it('preview cookie is ignored without admin and honoured for admin', async () => {
    const a = await createTestEvent(payload, { slug: uniqueSlug('prev-a'), isActive: true })
    createdEventIds.push(a.id)
    const b = await createTestEvent(payload, { slug: uniqueSlug('prev-b') })
    createdEventIds.push(b.id)
    const cookie = `sargamela-event-preview=${b.slug}`

    const anon = await getCurrentEvent({
      payload,
      headers: new Headers({ host: 'x.example.test', cookie }),
    })
    expect(anon?.id).toBe(a.id)

    const email = `${uniqueSlug('admin')}@example.test`
    const user = await payload.create({
      collection: 'users',
      data: { email, password: 'test-password-123', role: 'super-admin' } as never,
    })
    try {
      const { token } = await payload.login({
        collection: 'users',
        data: { email, password: 'test-password-123' },
      })
      const admin = await getCurrentEvent({
        payload,
        headers: new Headers({ host: 'x.example.test', cookie, authorization: `JWT ${token}` }),
      })
      expect(admin?.id).toBe(b.id)

      const resolvedAdmin = await resolveCurrentEvent({
        payload,
        headers: new Headers({ host: 'x.example.test', cookie, authorization: `JWT ${token}` }),
      })
      expect(resolvedAdmin.source).toBe('preview')
      const resolvedAnon = await resolveCurrentEvent({
        payload,
        headers: new Headers({ host: 'x.example.test', cookie }),
      })
      expect(resolvedAnon.source).toBe('active')

      const unknown = await getCurrentEvent({
        payload,
        headers: new Headers({
          host: 'x.example.test',
          cookie: 'sargamela-event-preview=nope',
          authorization: `JWT ${token}`,
        }),
      })
      expect(unknown?.id).toBe(a.id)
    } finally {
      await payload.delete({ collection: 'users', id: user.id })
    }
  })
  it('preview cookie is honoured for an event admin only on their own events', async () => {
    const a = await createTestEvent(payload, { slug: uniqueSlug('prev-own'), isActive: true })
    createdEventIds.push(a.id)
    const b = await createTestEvent(payload, { slug: uniqueSlug('prev-other') })
    createdEventIds.push(b.id)
    const email = `${uniqueSlug('ea')}@example.test`
    // Created first: the very first user on an empty collection is forced to super admin.
    const superUser = await createTestUser(payload, { role: 'super-admin' })
    const user = await createTestUser(payload, { role: 'event-admin', events: [a.id], email })
    try {
      const login = async (e: string) =>
        (
          await payload.login({
            collection: 'users',
            data: { email: e, password: 'test-password-123' },
          })
        ).token as string
      const resolve = async (token: string, slug: string) =>
        resolveCurrentEvent({
          payload,
          headers: new Headers({
            host: 'x.example.test',
            cookie: `sargamela-event-preview=${slug}`,
            authorization: `JWT ${token}`,
          }),
        })

      const eventAdminToken = await login(email)
      const other = await resolve(eventAdminToken, b.slug as string)
      expect(other.source).toBe('active')
      expect(other.event?.id).toBe(a.id)
      const own = await resolve(eventAdminToken, a.slug as string)
      expect(own.source).toBe('preview')
      expect(own.event?.id).toBe(a.id)

      const superToken = await login(superUser.email)
      const any = await resolve(superToken, b.slug as string)
      expect(any.source).toBe('preview')
      expect(any.event?.id).toBe(b.id)
    } finally {
      await deleteTestUser(payload, user.id)
      // The guard refuses deleting the last super admin; leaving one behind is fine.
      await deleteTestUser(payload, superUser.id).catch(() => undefined)
    }
  })
})
