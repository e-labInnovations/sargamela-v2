/**
 * Test-only Local API script, run with `payload run` (Playwright's own loader cannot import
 * the Payload config). Usage:
 *   payload run tests/e2e/helpers/events.ts seed
 *   payload run tests/e2e/helpers/events.ts activate <eventId>
 *   payload run tests/e2e/helpers/events.ts cleanup <stateJson>
 * `seed` prints one JSON line: { alphaId, betaId, originallyActiveIds }.
 */
import { getPayload, type RequiredDataFromCollectionSlug } from 'payload'

import config from '../../../src/payload.config'
import { assertTestDatabase } from './testDatabase'

const settingsData = (festName: string, tenant: string) =>
  ({ festName, tenant }) as RequiredDataFromCollectionSlug<'eventSettings'>
const seoData = (siteName: string, tenant: string, ogImage: string) =>
  ({
    siteName,
    siteDescription: `${siteName} live scores`,
    siteUrl: 'http://localhost:3000',
    tenant,
    ogImage,
  }) as RequiredDataFromCollectionSlug<'eventSeo'>

const run = async () => {
  // Must run before Payload connects: seeding flips isActive on real events.
  assertTestDatabase(process.env.DATABASE_URL)
  const [command, arg] = process.argv.slice(2)
  const payload = await getPayload({ config: await config })

  type State = {
    alphaId: string
    betaId: string
    mediaId: string
    originallyActiveIds: string[]
  }
  const cleanup = async (state: Partial<State>) => {
    for (const id of [state.alphaId, state.betaId]) {
      if (!id) continue
      for (const collection of ['eventSettings', 'eventSeo'] as const) {
        await payload.delete({ collection, where: { tenant: { equals: id } } })
      }
      await payload.delete({ collection: 'events', id })
    }
    if (state.mediaId) {
      await payload.db.deleteOne({ collection: 'media', where: { id: { equals: state.mediaId } } })
    }
    for (const id of state.originallyActiveIds ?? []) {
      await payload.update({ collection: 'events', id, data: { isActive: true } })
    }
  }

  const createEvent = async (
    festName: string,
    isActive: boolean,
    ogImage: string,
    key: 'alphaId' | 'betaId',
    state: Partial<State>,
  ): Promise<string> => {
    const slug = `e2e-${festName.toLowerCase().replace(/\W+/g, '-')}-${Date.now().toString(36)}`
    const event = await payload.create({
      collection: 'events',
      data: { name: festName, slug, isActive },
    })
    state[key] = event.id // recorded immediately so a later failure can still clean it up
    await payload.create({ collection: 'eventSettings', data: settingsData(festName, event.id) })
    await payload.create({ collection: 'eventSeo', data: seoData(festName, event.id, ogImage) })
    return event.id
  }

  if (command === 'seed') {
    const { docs } = await payload.find({
      collection: 'events',
      where: { isActive: { equals: true } },
      pagination: false,
      depth: 0,
    })
    const originallyActiveIds = docs.map((event) => event.id)
    const state: Partial<State> = { originallyActiveIds }
    try {
      // ogImage is a required upload; insert a bare media row so no file is written to disk.
      const media = await payload.db.create({
        collection: 'media',
        data: { alt: 'e2e', filename: 'e2e.png' },
      })
      state.mediaId = media.id as string
      await createEvent('Alpha Fest', true, state.mediaId, 'alphaId', state)
      await createEvent('Beta Fest', false, state.mediaId, 'betaId', state)
    } catch (error) {
      // Do not leave half-seeded data behind.
      await cleanup(state)
      throw error
    }
    console.log(`E2E_STATE ${JSON.stringify(state)}`)
  } else if (command === 'activate') {
    await payload.update({ collection: 'events', id: arg, data: { isActive: true } })
  } else if (command === 'cleanup') {
    await cleanup(JSON.parse(arg) as State)
  } else {
    throw new Error(`unknown command ${command}`)
  }
}

try {
  await run()
  process.exit(0)
} catch (error) {
  console.error(error)
  process.exit(1)
}
