/**
 * Adds sample events for trying the admin and site locally. Each sample has its own event
 * description, settings, SEO, theme, participants, categories, items and made-up results.
 * Pages, logos and media are copied from the active event (or, if a sample is live, the
 * most recently updated non-sample event).
 *
 *   DATABASE_URL=postgresql://…@127.0.0.1:5432/<local db> pnpm payload run scripts/seed-sample-events.ts
 *
 * Run it without NODE_ENV=production on a database a dev server has used: production mode
 * stops at Payload's "you've run in dev mode" migration prompt.
 *
 * Local databases only (refuses any host but localhost / 127.0.0.1). Re-running rewrites
 * the samples in place (same slugs). Nothing here changes which event is active.
 */
import config from '@payload-config'
import {
  commitTransaction,
  createLocalReq,
  getPayload,
  initTransaction,
  killTransaction,
  type Payload,
  type PayloadRequest,
} from 'payload'

import { cloneEvent } from '@/collections/Events/cloneEvent'
import type { EventSetting } from '@/payload-types'

type ItemDef = { title: string; type: 'group' | 'individual' }
type CategoryDef = { name: string; slug: string; items: ItemDef[] }

type Sample = {
  name: string
  slug: string
  description: string
  settings: {
    festName: string
    festDescription: string
    festDate: string
    festStatus: EventSetting['festStatus']
    intro: { topLabel: string; year: string; bottomText: string }
    flashNews: string
    tickerNews: string[]
    organizerName: string
    contactEmail: string
    contactPhone: string
    theme: {
      preset: EventSetting['theme']['preset']
      defaultMode: EventSetting['theme']['defaultMode']
    }
  }
  seo: { siteName: string; siteDescription: string; siteKeywords: string; themeColor: string }
  participants: [name: string, shortCode: string][]
  categories: CategoryDef[]
  /** Share of items (0–1) that get results. */
  resultsShare: number
  locked: boolean
}

const solo = (...titles: string[]): ItemDef[] =>
  titles.map((title) => ({ title, type: 'individual' }))
const group = (...titles: string[]): ItemDef[] => titles.map((title) => ({ title, type: 'group' }))

const SAMPLES: Sample[] = [
  {
    name: 'Sample · Sargamela 2024-25',
    slug: 'sample-2024-25',
    description: 'Finished fest kept for reference. Held at Farook Nagar Madrasa, 14–15 Dec 2024.',
    settings: {
      festName: 'Madrasa Sargamela 2024-25',
      festDescription: 'Range-level arts fest of madrasa students, Feroke range.',
      festDate: '2024-12-14T04:30:00.000Z',
      festStatus: 'completed',
      intro: { topLabel: 'ഫറോക്ക് റേഞ്ച്', year: '2024-25', bottomText: 'Final Results' },
      flashNews: 'Final results are out. Congratulations to all winners!',
      tickerNews: [
        'Thank you to all madrasas for taking part',
        'Prize distribution held on 15 Dec at 4 PM',
        'Certificates available at the range office',
      ],
      organizerName: 'Feroke Range Jam-iyyathul Mu-allimeen',
      contactEmail: 'range.feroke@example.org',
      contactPhone: '+91 94470 00001',
      theme: { preset: 'sunset', defaultMode: 'light' },
    },
    seo: {
      siteName: 'Madrasa Sargamela 2024-25',
      siteDescription: 'Final results of the 2024-25 Feroke range madrasa arts fest.',
      siteKeywords: 'sargamela, madrasa, arts fest, 2024, results',
      themeColor: '#c2410c',
    },
    participants: [
      ['Farook Nagar', 'FKN'],
      ['Chungam', 'CHG'],
      ['Karuvanthuruthy', 'KVT'],
      ['Kolathara', 'KLT'],
      ['Ramanattukara', 'RMK'],
      ['Nallalam', 'NLM'],
      ['Perumugham', 'PRM'],
    ],
    categories: [
      {
        name: 'Kids',
        slug: 'kids',
        items: solo('Bang', 'Story Telling', 'Colouring', 'Madh Song'),
      },
      {
        name: 'Junior',
        slug: 'junior',
        items: [
          ...solo('Qira-ath', 'Malayalam Speech', 'Pencil Drawing', 'Mappilappattu'),
          ...group('Group Song'),
        ],
      },
      {
        name: 'Senior',
        slug: 'senior',
        items: [
          ...solo('Arabic Speech', 'Essay Writing', 'Arabic Calligraphy', 'Quiz'),
          ...group('Daff Muttu'),
        ],
      },
    ],
    resultsShare: 1,
    locked: true,
  },
  {
    name: 'Sample · Sargamela 2025-26 (mid-fest)',
    slug: 'sample-2025-26',
    description:
      'Fest in progress: about half the results are in. Venue: Chaliyam Islamic Centre.',
    settings: {
      festName: 'Madrasa Sargamela 2025-26',
      festDescription: 'Two-day arts fest for eight madrasas of the Feroke range.',
      festDate: '2025-12-20T04:00:00.000Z',
      festStatus: 'live',
      intro: { topLabel: 'ഫറോക്ക് റേഞ്ച്', year: '2025-26', bottomText: 'Live Updates' },
      flashNews: 'Stage 2: Group Song results just announced',
      tickerNews: [
        'Lunch break 1:00 – 2:00 PM',
        'Senior Quiz moved to Stage 3',
        'Parents please collect ID cards at the help desk',
      ],
      organizerName: 'Feroke Range Madrasa Management Association',
      contactEmail: 'sargamela2025@example.org',
      contactPhone: '+91 94470 00002',
      theme: { preset: 'emerald', defaultMode: 'dark' },
    },
    seo: {
      siteName: 'Sargamela 2025-26 · Live',
      siteDescription: 'Live scores and results of Madrasa Sargamela 2025-26, Feroke range.',
      siteKeywords: 'sargamela, live results, madrasa fest, 2025',
      themeColor: '#047857',
    },
    participants: [
      ['Feroke Town', 'FRT'],
      ['Kadalundi', 'KDL'],
      ['Mannur', 'MNR'],
      ['Cheruvannur', 'CVR'],
      ['Kallampara', 'KLP'],
      ['Pulikkal', 'PLK'],
      ['Chaliyam', 'CHL'],
      ['Beypore', 'BPR'],
    ],
    categories: [
      {
        name: 'Kids',
        slug: 'kids',
        items: solo('Bang', 'Story Telling', 'Colouring', 'Islamic Rhymes'),
      },
      {
        name: 'Sub Junior',
        slug: 'sub-junior',
        items: [...solo('Qira-ath', 'Malayalam Speech', 'Madh Song'), ...group('Group Song')],
      },
      {
        name: 'Junior',
        slug: 'junior',
        items: [
          ...solo('Hifz', 'English Speech', 'Water Colour', 'Mappilappattu'),
          ...group('Arabana Muttu'),
        ],
      },
      {
        name: 'Senior',
        slug: 'senior',
        items: [
          ...solo('Arabic Speech', 'Essay Writing', 'Quiz', 'Arabic Calligraphy'),
          ...group('Burda Majlis', 'Daff Muttu'),
        ],
      },
    ],
    resultsShare: 0.5,
    locked: false,
  },
  {
    name: 'Sample · Sargamela 2027-28',
    slug: 'sample-2027-28',
    description: 'Planning stage. Items and madrasas still being confirmed; no results yet.',
    settings: {
      festName: 'Madrasa Sargamela 2027-28',
      festDescription: 'Upcoming range arts fest. New this year: a separate girls category.',
      festDate: '2027-12-18T04:00:00.000Z',
      festStatus: 'upcoming',
      intro: { topLabel: 'ഫറോക്ക് റേഞ്ച്', year: '2027-28', bottomText: 'Coming Soon' },
      flashNews: 'Registrations open until 30 November',
      tickerNews: ['Item list published', 'Venue to be announced'],
      organizerName: 'Feroke Range Jam-iyyathul Mu-allimeen',
      contactEmail: 'sargamela2027@example.org',
      contactPhone: '+91 94470 00003',
      theme: { preset: 'royal', defaultMode: 'system' },
    },
    seo: {
      siteName: 'Sargamela 2027-28',
      siteDescription: 'Schedule and registrations for Madrasa Sargamela 2027-28.',
      siteKeywords: 'sargamela, 2027, madrasa arts fest, registration',
      themeColor: '#4338ca',
    },
    participants: [
      ['Olavanna', 'OLV'],
      ['Kottooli', 'KTL'],
      ['Mankavu', 'MKV'],
      ['Pantheeramkavu', 'PTK'],
      ['Kunnamangalam', 'KNM'],
    ],
    categories: [
      { name: 'Sub Junior', slug: 'sub-junior', items: solo('Bang', 'Qira-ath', 'Story Telling') },
      {
        name: 'Senior',
        slug: 'senior',
        items: [...solo('Arabic Speech', 'Quiz'), ...group('Daff Muttu')],
      },
      {
        name: 'Girls',
        slug: 'girls',
        items: [...solo('Madh Song', 'Essay Writing'), ...group('Group Song')],
      },
    ],
    resultsShare: 0,
    locked: false,
  },
]

/** Small seeded PRNG so re-seeding gives the same results. */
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
  let host = ''
  try {
    host = new URL(process.env.DATABASE_URL ?? '').hostname
  } catch {
    // fall through
  }
  if (host !== 'localhost' && host !== '127.0.0.1') {
    throw new Error(`refusing to seed: DATABASE_URL host is "${host || 'unset'}", not localhost`)
  }
}

const forEvent = (eventId: string) => ({ tenant: { equals: eventId } })

/** Deletes every doc of a collection that belongs to the event. */
const clear = async (
  payload: Payload,
  req: PayloadRequest,
  collection: 'competitionItems' | 'competitionCategories' | 'participants',
  eventId: string,
) => {
  await payload.delete({ collection, where: forEvent(eventId), req })
}

const seedOne = async (payload: Payload, sourceEventId: string, sample: Sample, seed: number) => {
  const req = await createLocalReq({ context: { disableRevalidate: true } }, payload)
  await initTransaction(req)
  try {
    const existing = await payload.find({
      collection: 'events',
      where: { slug: { equals: sample.slug } },
      limit: 1,
      depth: 0,
      req,
    })
    let event = existing.docs[0]
    if (event) {
      // Unlock so the edits below are allowed; locked again at the end if the sample says so.
      event = await payload.update({
        collection: 'events',
        id: event.id,
        data: { name: sample.name, description: sample.description, locked: false },
        req,
      })
    } else {
      event = await cloneEvent({
        req,
        sourceEventId,
        name: sample.name,
        slug: sample.slug,
        description: sample.description,
      })
    }
    const eventId = event.id

    // Settings and SEO: the clone made one of each; update them in place.
    const settings = (
      await payload.find({
        collection: 'eventSettings',
        where: forEvent(eventId),
        limit: 1,
        depth: 0,
        req,
      })
    ).docs[0]
    if (!settings) throw new Error('no event settings')
    const s = sample.settings
    await payload.update({
      collection: 'eventSettings',
      id: settings.id,
      data: {
        festName: s.festName,
        festDescription: s.festDescription,
        festDate: s.festDate,
        festStatus: s.festStatus,
        introSlide: {
          ...settings.introSlide,
          topLabel: s.intro.topLabel,
          titleLine3: s.intro.year,
          bottomText: s.intro.bottomText,
        },
        flashNews: s.flashNews,
        tickerNews: s.tickerNews.map((text) => ({ text })),
        organizerName: s.organizerName,
        contactEmail: s.contactEmail,
        contactPhone: s.contactPhone,
        theme: { ...settings.theme, preset: s.theme.preset, defaultMode: s.theme.defaultMode },
      },
      req,
    })

    const seo = (
      await payload.find({ collection: 'eventSeo', where: forEvent(eventId), limit: 1, depth: 0, req })
    ).docs[0]
    if (seo) {
      await payload.update({
        collection: 'eventSeo',
        id: seo.id,
        data: {
          siteName: sample.seo.siteName,
          siteDescription: sample.seo.siteDescription,
          siteKeywords: sample.seo.siteKeywords,
          ogTitle: sample.seo.siteName,
          ogDescription: sample.seo.siteDescription,
          themeColor: sample.seo.themeColor,
        },
        req,
      })
    }

    // Roster, categories and items are replaced wholesale with the sample's own.
    await clear(payload, req, 'competitionItems', eventId)
    await clear(payload, req, 'competitionCategories', eventId)
    await clear(payload, req, 'participants', eventId)

    const participantIds: string[] = []
    for (const [name, shortCode] of sample.participants) {
      const p = await payload.create({
        collection: 'participants',
        data: { tenant: eventId, name, shortCode, active: true },
        req,
      })
      participantIds.push(p.id)
    }

    const gradeKeys = (settings.gradeSystem ?? []).map((g) => g.key).filter(Boolean) as string[]
    const rand = rng(seed)
    const totalItems = sample.categories.reduce((n, c) => n + c.items.length, 0)
    const resultsTarget = Math.round(totalItems * sample.resultsShare)
    let withResults = 0
    let order = 0

    for (const [catIndex, cat] of sample.categories.entries()) {
      const category = await payload.create({
        collection: 'competitionCategories',
        data: {
          tenant: eventId,
          name: cat.name,
          slug: cat.slug,
          generateSlug: false,
          order: catIndex + 1,
        },
        req,
      })
      for (const item of cat.items) {
        order += 1
        const hasResults = withResults < resultsTarget
        const [first, second, third, ...rest] = shuffle(participantIds, rand)
        const graded = hasResults && gradeKeys.length ? rest.slice(0, Math.floor(rand() * 3)) : []
        await payload.create({
          collection: 'competitionItems',
          data: {
            tenant: eventId,
            title: item.title,
            category: category.id,
            type: item.type,
            order,
            active: true,
            results: hasResults ? { First: first, Second: second, Third: third } : {},
            grade: graded.map((participant) => ({
              participant,
              grade: gradeKeys[Math.floor(rand() * gradeKeys.length)],
            })),
          },
          req,
        })
        if (hasResults) withResults += 1
      }
    }

    // Lock last: a locked event refuses every edit above.
    if (sample.locked) {
      await payload.update({ collection: 'events', id: eventId, data: { locked: true }, req })
    }

    await commitTransaction(req)
    console.log(
      `${existing.docs[0] ? 'updated' : 'added  '} ${sample.slug}: ` +
        `${sample.participants.length} madrasas, ${sample.categories.length} categories, ` +
        `${withResults}/${totalItems} items with results, ${s.theme.preset} theme, ` +
        `${s.festStatus}${sample.locked ? ', locked' : ''}`,
    )
  } catch (error) {
    await killTransaction(req)
    throw new Error(`${sample.slug}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

const main = async () => {
  assertLocalDatabase()
  const payload = await getPayload({ config })
  // Pages and media come from a real (non-sample) event: the active one if it is real,
  // otherwise the most recently updated one.
  const sampleSlugs = SAMPLES.map((s) => s.slug)
  const real = await payload.find({
    collection: 'events',
    where: { slug: { not_in: sampleSlugs } },
    sort: '-updatedAt',
    limit: 100,
    depth: 0,
  })
  const source = real.docs.find((e) => e.isActive) ?? real.docs[0]
  if (!source) throw new Error('no non-sample event to copy pages and media from')
  console.log(`copying pages and media from "${source.name}"`)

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
