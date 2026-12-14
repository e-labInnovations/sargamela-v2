// @vitest-environment node
// jose (JWT signing) rejects jsdom's Uint8Array realm, so this file runs in plain node.
import { getPayload, type Payload } from 'payload'
import config from '@/payload.config'
import { NextRequest } from 'next/server'

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { User } from '@/payload-types'
import { pageDraftOptions } from '@/utilities/events/pageDraftOptions'

import { createTestEvent, deleteTestEvent, uniqueSlug } from './helpers/events'
import { createTestUser, deleteTestUser } from './helpers/users'

const draft = vi.hoisted(() => ({ isEnabled: false, enable: vi.fn(), disable: vi.fn() }))
vi.mock('next/headers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/headers')>()),
  draftMode: async () => draft,
}))

const { GET: previewGET } = await import('@/app/(frontend)/next/preview/route')

const superAdmin = { id: 'su', role: 'super-admin', tenants: [] } as unknown as User
const eventAdmin = { id: 'ea', role: 'event-admin', tenants: [{ tenant: 'own' }] } as unknown as User

describe('page draft options', () => {
  const published = { draft: false, overrideAccess: false }
  const drafts = { draft: true, overrideAccess: true }

  it('serves drafts to a user who can access the event', () => {
    expect(pageDraftOptions({ draftEnabled: true, user: eventAdmin, eventId: 'own' })).toEqual(drafts)
    expect(pageDraftOptions({ draftEnabled: true, user: superAdmin, eventId: 'any' })).toEqual(drafts)
  })

  it("serves only published pages for another event's drafts", () => {
    expect(pageDraftOptions({ draftEnabled: true, user: eventAdmin, eventId: 'other' })).toEqual(published)
  })

  it('serves only published pages without a user or without draft mode', () => {
    expect(pageDraftOptions({ draftEnabled: true, user: null, eventId: 'own' })).toEqual(published)
    expect(pageDraftOptions({ draftEnabled: false, user: superAdmin, eventId: 'own' })).toEqual(published)
  })
})

describe('preview route', () => {
  let payload: Payload
  let eventId: string
  let user: User
  let token: string
  const secret = 'test-preview-secret'
  const originalSecret = process.env.PREVIEW_SECRET

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    process.env.PREVIEW_SECRET = secret
    eventId = (await createTestEvent(payload, { slug: uniqueSlug('prev') })).id
    const email = `${uniqueSlug('prev')}@example.test`
    user = await createTestUser(payload, { role: 'event-admin', events: [eventId], email })
    token = (
      await payload.login({ collection: 'users', data: { email, password: 'test-password-123' } })
    ).token as string
  })

  afterAll(async () => {
    process.env.PREVIEW_SECRET = originalSecret
    await deleteTestUser(payload, user.id)
    await deleteTestEvent(payload, eventId)
  })

  afterEach(() => {
    draft.enable.mockClear()
    draft.disable.mockClear()
  })

  const url = `http://localhost/next/preview?path=/home&collection=pages&slug=home&previewSecret=${secret}`

  it('refuses a request with the secret but no login', async () => {
    const res = await previewGET(new NextRequest(url))
    expect(res.status).toBe(403)
    expect(draft.enable).not.toHaveBeenCalled()
  })

  it('enables draft mode for a logged-in user', async () => {
    const request = new NextRequest(url, { headers: { authorization: `JWT ${token}` } })
    // `redirect()` throws Next's redirect signal.
    await expect(previewGET(request)).rejects.toThrow()
    expect(draft.enable).toHaveBeenCalled()
  })
})
