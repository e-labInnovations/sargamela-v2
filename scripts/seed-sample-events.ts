/**
 * Adds a few sample events for trying the admin and site locally: each one is a clone of
 * the active event with its own theme, status and made-up results.
 *
 *   DATABASE_URL=postgresql://…@127.0.0.1:5432/<local db> pnpm payload run scripts/seed-sample-events.ts
 *
 * Run it without NODE_ENV=production on a database a dev server has used: production mode
 * stops at Payload's "you've run in dev mode" migration prompt.
 *
 * Local databases only (refuses any host but localhost / 127.0.0.1). Safe to re-run: events
 * whose slug already exists are skipped. Nothing here changes which event is active.
 */
import config from '@payload-config'
import {
  commitTransaction,
  createLocalReq,
  getPayload,
  initTransaction,
  killTransaction,
  type Payload,
} from 'payload'

import { cloneEvent } from '@/collections/Events/cloneEvent'
import type { EventSetting } from '@/payload-types'

type Sample = {
  name: string
  slug: string
  year: string
  status: EventSetting['festStatus']
  preset: EventSetting['theme']['preset']
  defaultMode: EventSetting['theme']['defaultMode']
  /** Share of items (0–1) that get results. */
  resultsShare: number
  locked: boolean
}

const SAMPLES: Sample[] = [
  {
    name: 'Sample · Sargamela 2024-25',
    slug: 'sample-2024-25',
    year: '2024',
    status: 'completed',
    preset: 'sunset',
    defaultMode: 'light',
    resultsShare: 1,
    locked: true,
  },
  {
    name: 'Sample · Sargamela 2025-26 (mid-fest)',
    slug: 'sample-2025-26',
    year: '2025',
    status: 'live',
    preset: 'emerald',
    defaultMode: 'dark',
    resultsShare: 0.5,
    locked: false,
  },
  {
    name: 'Sample · Sargamela 2027-28',
    slug: 'sample-2027-28',
    year: '2027',
    status: 'upcoming',
    preset: 'royal',
    defaultMode: 'system',
    resultsShare: 0,
    locked: false,
  },
]

/** Small seeded PRNG so re-seeding a fresh database gives the same results. */
const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}

const shuffle = <T>(items: T[], rand: () => number): T[] => {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

const assertLocalDatabase = () => {
  const url = process.env.DATABASE_URL ?? ''
  let host = ''
  try {
    host = new URL(url).hostname
  } catch {
    // fall through
  }
  if (host !== 'localhost' && host !== '127.0.0.1') {
    throw new Error(`refusing to seed: DATABASE_URL host is "${host || 'unset'}", not localhost`)
  }
}

const seedOne = async (payload: Payload, sourceEventId: string, sample: Sample, seed: number) => {
  const taken = await payload.count({ collection: 'events', where: { slug: { equals: sample.slug } } })
  if (taken.totalDocs > 0) {
    console.log(`skip  ${sample.slug} (already exists)`)
    return
  }

  const req = await createLocalReq({ context: { disableRevalidate: true } }, payload)
  await initTransaction(req)
  try {
    const event = await cloneEvent({ req, sourceEventId, name: sample.name, slug: sample.slug })

    const settings = await payload.find({
      collection: 'eventSettings',
      where: { tenant: { equals: event.id } },
      limit: 1,
      depth: 0,
      req,
    })
    const settingsDoc = settings.docs[0]
    if (settingsDoc) {
      await payload.update({
        collection: 'eventSettings',
        id: settingsDoc.id,
        data: {
          festName: sample.name.replace(/^Sample · /, ''),
          festStatus: sample.status,
          introSlide: { ...settingsDoc.introSlide, titleLine3: sample.year },
          theme: { ...settingsDoc.theme, preset: sample.preset, defaultMode: sample.defaultMode },
        },
        req,
      })
    }

    const participants = await payload.find({
      collection: 'participants',
      where: { tenant: { equals: event.id } },
      limit: 500,
      depth: 0,
      req,
    })
    const ids = participants.docs.map((p) => p.id)
    const gradeKeys = (settingsDoc?.gradeSystem ?? []).map((g) => g.key).filter(Boolean) as string[]

    const items = await payload.find({
      collection: 'competitionItems',
      where: { tenant: { equals: event.id } },
      limit: 1000,
      depth: 0,
      sort: 'order',
      req,
    })
    const rand = rng(seed)
    const withResults = Math.round(items.docs.length * sample.resultsShare)
    if (ids.length >= 3) {
      for (const item of items.docs.slice(0, withResults)) {
        const [first, second, third, ...rest] = shuffle(ids, rand)
        const graded = gradeKeys.length ? rest.slice(0, Math.floor(rand() * 3)) : []
        await payload.update({
          collection: 'competitionItems',
          id: item.id,
          data: {
            results: { First: first, Second: second, Third: third },
            grade: graded.map((participant) => ({
              participant,
              grade: gradeKeys[Math.floor(rand() * gradeKeys.length)],
            })),
          },
          req,
        })
      }
    }

    // Lock last: a locked event refuses every edit above.
    if (sample.locked) {
      await payload.update({ collection: 'events', id: event.id, data: { locked: true }, req })
    }

    await commitTransaction(req)
    console.log(
      `added ${sample.slug}: ${withResults}/${items.docs.length} items with results, ` +
        `${sample.preset} theme, ${sample.status}${sample.locked ? ', locked' : ''}`,
    )
  } catch (error) {
    await killTransaction(req)
    throw error
  }
}

const main = async () => {
  assertLocalDatabase()
  const payload = await getPayload({ config })
  const active = await payload.find({
    collection: 'events',
    where: { isActive: { equals: true } },
    limit: 1,
    depth: 0,
  })
  const source = active.docs[0]
  if (!source) throw new Error('no active event to copy from')
  console.log(`copying from "${source.name}"`)

  let seed = 2024
  for (const sample of SAMPLES) await seedOne(payload, source.id, sample, seed++)
}

// Top-level await: `payload run` exits as soon as this module has been evaluated.
try {
  await main()
  process.exit(0)
} catch (error: unknown) {
  console.error('seed: FAILED.', error instanceof Error ? error.message : error)
  process.exit(1)
}
