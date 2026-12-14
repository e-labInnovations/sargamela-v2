import { describe, expect, it } from 'vitest'

import { findNewResults, toResultSnapshots, type ResultSnapshot } from '@/live/announcements'
import { LIVE_DEFAULTS, resolveLiveScreen } from '@/live/config'
import { buildLiveSequence, paginatePivot } from '@/live/sequence'
import type { PivotTableData } from '@/types/common'

const table = (title: string, items: number, rows = 3): PivotTableData => ({
  title,
  headers: Array.from({ length: items }, (_, i) => `${title} item ${i + 1}`),
  rows: Array.from({ length: rows }, (_, r) => ({
    category: `P${r + 1}`,
    values: Array.from({ length: items }, (_, i) => (i + r) % 4),
    firsts: Array.from({ length: items }, (_, i) => i % 3 === r),
    total: 0,
  })),
})

describe('resolveLiveScreen', () => {
  it('fills every missing value with the defaults', () => {
    expect(resolveLiveScreen(undefined)).toEqual(LIVE_DEFAULTS)
    expect(resolveLiveScreen(null)).toEqual(LIVE_DEFAULTS)
    expect(resolveLiveScreen({})).toEqual(LIVE_DEFAULTS)
  })

  it('keeps valid values and clamps out-of-range ones', () => {
    const r = resolveLiveScreen({
      slideSeconds: { intro: 7, scoreboard: 1, table: 999 },
      itemsPerPage: 50,
      showSlides: { intro: false },
      announceResults: false,
    })
    expect(r.slideSeconds.intro).toBe(7)
    expect(r.slideSeconds.scoreboard).toBe(3)
    expect(r.slideSeconds.table).toBe(120)
    expect(r.slideSeconds.flash).toBe(LIVE_DEFAULTS.slideSeconds.flash)
    expect(r.itemsPerPage).toBe(12)
    expect(r.showSlides.intro).toBe(false)
    expect(r.showSlides.scoreboard).toBe(true)
    expect(r.announceResults).toBe(false)
  })
})

describe('paginatePivot', () => {
  it('splits columns into pages and keeps rows aligned', () => {
    const pages = paginatePivot(table('Kids', 7), 3)
    expect(pages.map((p) => p.headers.length)).toEqual([3, 3, 1])
    expect(pages[1]!.headers[0]).toBe('Kids item 4')
    expect(pages[1]!.rows[0]!.values).toEqual(table('Kids', 7).rows[0]!.values.slice(3, 6))
    expect(pages[1]!.rows[0]!.firsts).toEqual(table('Kids', 7).rows[0]!.firsts.slice(3, 6))
    expect(pages.map((p) => [p.page, p.pageCount])).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ])
  })

  it('keeps each row total for the whole category on every page', () => {
    const t = table('Kids', 5)
    t.rows[0]!.total = 42
    expect(paginatePivot(t, 2).every((p) => p.rows[0]!.total === 42)).toBe(true)
  })

  it('returns one page for a category that fits, and none for an empty one', () => {
    expect(paginatePivot(table('Kids', 2), 6)).toHaveLength(1)
    expect(paginatePivot(table('Kids', 0), 6)).toHaveLength(0)
  })
})

describe('buildLiveSequence', () => {
  const base = {
    config: LIVE_DEFAULTS,
    tables: [table('Kids', 8), table('Senior', 2)],
    hasFlash: true,
    hasAd: true,
  }

  it('orders intro, flash, scoreboard, table pages, ad', () => {
    const seq = buildLiveSequence({ ...base, config: { ...LIVE_DEFAULTS, itemsPerPage: 6 } })
    expect(seq.map((s) => s.type)).toEqual(['INTRO', 'FLASH', 'SCOREBOARD', 'TABLE', 'TABLE', 'TABLE', 'AD'])
    expect(seq.filter((s) => s.type === 'TABLE').map((s) => s.durationMs)).toEqual([
      LIVE_DEFAULTS.slideSeconds.table * 1000,
      LIVE_DEFAULTS.slideSeconds.table * 1000,
      LIVE_DEFAULTS.slideSeconds.table * 1000,
    ])
  })

  it('drops switched-off slides and slides without content', () => {
    const seq = buildLiveSequence({
      ...base,
      hasFlash: false,
      config: { ...LIVE_DEFAULTS, showSlides: { ...LIVE_DEFAULTS.showSlides, intro: false, ad: false } },
    })
    expect(seq.map((s) => s.type)).toEqual(['SCOREBOARD', 'TABLE', 'TABLE', 'TABLE'])
  })

  it('falls back to the scoreboard when everything is switched off', () => {
    const off = { intro: false, flash: false, scoreboard: false, tables: false, ad: false }
    const seq = buildLiveSequence({ ...base, config: { ...LIVE_DEFAULTS, showSlides: off } })
    expect(seq.map((s) => s.type)).toEqual(['SCOREBOARD'])
  })
})

describe('findNewResults', () => {
  const snap = (id: string, first: string | null, second: string | null = null): ResultSnapshot => ({
    id,
    title: `Item ${id}`,
    category: 'Kids',
    type: 'individual',
    first,
    second,
    third: null,
  })

  it('announces nothing on the first load', () => {
    expect(findNewResults(null, [snap('a', 'P1')])).toEqual([])
  })

  it('announces items whose first place appeared since the last load', () => {
    const before = [snap('a', null), snap('b', 'P2'), snap('c', null)]
    const after = [snap('a', 'P1'), snap('b', 'P2'), snap('c', null), snap('d', 'P3')]
    expect(findNewResults(before, after).map((r) => r.id)).toEqual(['a', 'd'])
  })

  it('announces again when the winner of an item changes', () => {
    expect(findNewResults([snap('a', 'P1')], [snap('a', 'P2')]).map((r) => r.id)).toEqual(['a'])
  })

  it('ignores items that only lost their result or only changed lower places', () => {
    expect(findNewResults([snap('a', 'P1')], [snap('a', null)])).toEqual([])
    expect(findNewResults([snap('a', 'P1')], [snap('a', 'P1', 'P2')])).toEqual([])
  })
})

describe('toResultSnapshots', () => {
  it('reads populated items from the detailed API', () => {
    const items = [
      {
        id: 'i1',
        title: 'Group Song',
        type: 'group',
        category: { id: 'c1', name: 'Junior' },
        results: { First: { id: 'p1', name: 'Kadalundi' }, Second: { id: 'p2', name: 'Mannur' }, Third: null },
      },
      { id: 'i2', title: 'Quiz', type: 'individual', category: 'c2', results: {} },
    ]
    expect(toResultSnapshots(items)).toEqual([
      { id: 'i1', title: 'Group Song', category: 'Junior', type: 'group', first: 'Kadalundi', second: 'Mannur', third: null },
      { id: 'i2', title: 'Quiz', category: '', type: 'individual', first: null, second: null, third: null },
    ])
  })

  it('skips malformed entries', () => {
    expect(toResultSnapshots([null, 'x', { title: 'no id' }] as unknown[])).toEqual([])
    expect(toResultSnapshots(undefined)).toEqual([])
  })
})
