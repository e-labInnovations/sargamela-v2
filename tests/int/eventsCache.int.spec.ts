// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

const unstableCache = vi.hoisted(() => vi.fn((load: () => Promise<unknown>) => load))
const revalidateTag = vi.hoisted(() => vi.fn())
vi.mock('next/cache', () => ({ unstable_cache: unstableCache, revalidateTag }))

import {
  EVENTS_CACHE_REVALIDATE_SECONDS,
  EVENTS_CACHE_TAG,
  getActiveEvent,
  getEventsWithDomains,
} from '@/utilities/events/getEventsCache'
import {
  POST_COMMIT_REVALIDATE_DELAY_MS,
  revalidateEventsAfterChange,
} from '@/collections/Events/hooks/revalidateEvents'

const fakePayload = () =>
  ({
    find: vi.fn(async () => ({ docs: [] })),
    logger: { debug: vi.fn(), warn: vi.fn() },
  }) as never

describe('events cache', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('gives both lookups a TTL and the events tag', async () => {
    await getEventsWithDomains(fakePayload())
    await getActiveEvent(fakePayload())
    expect(unstableCache).toHaveBeenCalledTimes(2)
    for (const call of unstableCache.mock.calls as unknown as unknown[][]) {
      expect(call[2]).toEqual({
        tags: [EVENTS_CACHE_TAG],
        revalidate: EVENTS_CACHE_REVALIDATE_SECONDS,
      })
    }
    expect(EVENTS_CACHE_REVALIDATE_SECONDS).toBeGreaterThan(0)
  })

  it('revalidates immediately and again after the commit delay', () => {
    vi.useFakeTimers()
    const payload = fakePayload()
    const run = (context: Record<string, unknown>) =>
      (revalidateEventsAfterChange as unknown as (a: unknown) => unknown)({
        doc: {},
        req: { payload, context },
      })

    run({})
    expect(revalidateTag).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(POST_COMMIT_REVALIDATE_DELAY_MS)
    expect(revalidateTag).toHaveBeenCalledTimes(2)

    revalidateTag.mockClear()
    run({ disableRevalidate: true })
    vi.advanceTimersByTime(POST_COMMIT_REVALIDATE_DELAY_MS)
    expect(revalidateTag).not.toHaveBeenCalled()
  })

  it('warns on unexpected revalidate failures but only debugs the outside-request case', () => {
    const payload = fakePayload() as unknown as { logger: { debug: any; warn: any } }
    const run = () =>
      (revalidateEventsAfterChange as unknown as (a: unknown) => unknown)({
        doc: {},
        req: { payload, context: { disableRevalidate: false } },
      })
    vi.useFakeTimers()
    revalidateTag.mockImplementationOnce(() => {
      throw new Error('Invariant: static generation store missing in revalidateTag')
    })
    run()
    expect(payload.logger.debug).toHaveBeenCalledTimes(1)
    expect(payload.logger.warn).not.toHaveBeenCalled()

    revalidateTag.mockImplementationOnce(() => {
      throw new Error('boom')
    })
    run()
    expect(payload.logger.warn).toHaveBeenCalledTimes(1)
  })
})
