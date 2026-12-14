import { getPayload, Payload, type RequiredDataFromCollectionSlug } from 'payload'
import config from '@/payload.config'
import type { EventSeo, EventSetting } from '@/payload-types'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  EventSeoMissingError,
  EventSettingsMissingError,
  getEventSeo,
  getEventSettings,
} from '@/utilities/events/getEventSettings'

import { createTestEvent, deleteTestEvent, uniqueSlug } from './helpers/events'

let payload: Payload
const createdEventIds: string[] = []
const mediaIds: string[] = []

const settingsData = (festName: string, tenant: string) =>
  ({ festName, tenant }) as Partial<EventSetting> as RequiredDataFromCollectionSlug<'eventSettings'>
const seoData = (siteName: string, tenant: string, ogImage: string) =>
  ({
    siteName,
    tenant,
    siteUrl: 'https://example.test',
    ogImage,
  }) as Partial<EventSeo> as RequiredDataFromCollectionSlug<'eventSeo'>

describe('event settings/seo readers', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
  })

  afterAll(async () => {
    for (const id of createdEventIds) {
      await deleteTestEvent(payload, id)
    }
    for (const id of mediaIds) {
      await payload.db.deleteOne({ collection: 'media', where: { id: { equals: id } } })
    }
  })

  it('returns settings of the requested event only', async () => {
    const a = await createTestEvent(payload, { slug: uniqueSlug('set-a') })
    createdEventIds.push(a.id)
    const b = await createTestEvent(payload, { slug: uniqueSlug('set-b') })
    createdEventIds.push(b.id)
    await payload.create({ collection: 'eventSettings', data: settingsData('A Fest', a.id) })
    await payload.create({ collection: 'eventSettings', data: settingsData('B Fest', b.id) })

    expect((await getEventSettings(payload, b.id)).festName).toBe('B Fest')
    expect((await getEventSettings(payload, a.id)).festName).toBe('A Fest')
  })

  it('returns seo of the requested event only', async () => {
    const a = await createTestEvent(payload, { slug: uniqueSlug('seo-a') })
    createdEventIds.push(a.id)
    const b = await createTestEvent(payload, { slug: uniqueSlug('seo-b') })
    createdEventIds.push(b.id)
    // ogImage is a required upload; insert a bare media row through the db adapter so no file
    // is written to disk.
    const media = await payload.db.create({
      collection: 'media',
      data: { alt: 'test', filename: 'test.png' },
    })
    mediaIds.push(media.id as string)
    await payload.create({ collection: 'eventSeo', data: seoData('A Site', a.id, media.id) })
    await payload.create({ collection: 'eventSeo', data: seoData('B Site', b.id, media.id) })

    expect((await getEventSeo(payload, b.id)).siteName).toBe('B Site')
  })

  it('throws when the event has no settings or seo', async () => {
    const event = await createTestEvent(payload, { slug: uniqueSlug('empty') })
    createdEventIds.push(event.id)

    await expect(getEventSettings(payload, event.id)).rejects.toBeInstanceOf(
      EventSettingsMissingError,
    )
    await expect(getEventSeo(payload, event.id)).rejects.toBeInstanceOf(EventSeoMissingError)
  })

  it('defaults appearance settings for a new event', async () => {
    const event = await createTestEvent(payload, { slug: uniqueSlug('theme-def') })
    createdEventIds.push(event.id)
    const doc = await payload.create({
      collection: 'eventSettings',
      data: settingsData('Theme Fest', event.id),
    })
    expect(doc.theme?.preset).toBe('classic')
    expect(doc.theme?.defaultMode).toBe('light')
    expect(doc.theme?.allowVisitorToggle).toBe(true)
  })

  it('rejects an invalid custom hex and accepts valid or empty ones', async () => {
    const event = await createTestEvent(payload, { slug: uniqueSlug('theme-hex') })
    createdEventIds.push(event.id)
    const doc = await payload.create({
      collection: 'eventSettings',
      data: settingsData('Hex Fest', event.id),
    })
    await expect(
      payload.update({
        collection: 'eventSettings',
        id: doc.id,
        data: { theme: { preset: 'custom', custom: { primary: 'zzz' } } },
      }),
    ).rejects.toMatchObject({
      data: { errors: [{ path: 'theme.custom.primary' }] },
    })
    const ok = await payload.update({
      collection: 'eventSettings',
      id: doc.id,
      data: { theme: { preset: 'custom', custom: { primary: '#ABC', accent: '' } } },
    })
    expect(ok.theme?.custom?.primary).toBe('#ABC')
  })
  it('rejects garbage theme.pasted and stores a valid one normalised', async () => {
    const event = await createTestEvent(payload, { slug: uniqueSlug('theme-pasted') })
    createdEventIds.push(event.id)
    const doc = await payload.create({
      collection: 'eventSettings',
      data: settingsData('Pasted Fest', event.id),
    })
    await expect(
      payload.update({
        collection: 'eventSettings',
        id: doc.id,
        data: { theme: { preset: 'pasted', pasted: { light: { background: 'red;}' } } } },
      }),
    ).rejects.toMatchObject({
      data: { errors: [{ path: 'theme.pasted' }] },
    })
    await expect(
      payload.update({
        collection: 'eventSettings',
        id: doc.id,
        data: { theme: { preset: 'pasted' } },
      }),
    ).rejects.toMatchObject({
      data: { errors: [{ path: 'theme.pasted' }] },
    })
    const ok = await payload.update({
      collection: 'eventSettings',
      id: doc.id,
      data: {
        theme: {
          preset: 'pasted',
          pasted: { name: 'T', light: { background: '#fff', primary: '#047857' } },
        },
      },
    })
    const pasted = ok.theme?.pasted as { name: string; dark: Record<string, string> }
    expect(pasted.name).toBe('T')
    expect(pasted.dark.background).toMatch(/^\d/)
  })
})
