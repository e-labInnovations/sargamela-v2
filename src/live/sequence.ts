import type { PivotTableData } from '@/types/common'

import type { LiveScreenConfig } from './config'

/** One page of a category's results grid: a slice of its items (columns), all rows. */
export type PivotPage = PivotTableData & { page: number; pageCount: number }

/** Splits a category's grid into pages of `perPage` items. Row totals stay whole-category. */
export const paginatePivot = (table: PivotTableData, perPage: number): PivotPage[] => {
  const size = Math.max(1, perPage)
  const pageCount = Math.ceil(table.headers.length / size)
  return Array.from({ length: pageCount }, (_, i) => {
    const start = i * size
    const end = start + size
    return {
      title: table.title,
      headers: table.headers.slice(start, end),
      rows: table.rows.map((row) => ({
        ...row,
        values: row.values.slice(start, end),
        firsts: row.firsts.slice(start, end),
      })),
      page: i + 1,
      pageCount,
    }
  })
}

export type LiveSlide =
  | { type: 'INTRO'; durationMs: number }
  | { type: 'FLASH'; durationMs: number }
  | { type: 'SCOREBOARD'; durationMs: number }
  | { type: 'TABLE'; durationMs: number; data: PivotPage }
  | { type: 'AD'; durationMs: number }

/** The rotating slides, in order, with their durations. Never empty. */
export const buildLiveSequence = ({
  config,
  tables,
  hasFlash,
  hasAd,
}: {
  config: LiveScreenConfig
  tables: PivotTableData[]
  hasFlash: boolean
  hasAd: boolean
}): LiveSlide[] => {
  const { showSlides: show, slideSeconds: secs } = config
  const ms = (s: number) => s * 1000
  const out: LiveSlide[] = []
  if (show.intro) out.push({ type: 'INTRO', durationMs: ms(secs.intro) })
  if (show.flash && hasFlash) out.push({ type: 'FLASH', durationMs: ms(secs.flash) })
  if (show.scoreboard) out.push({ type: 'SCOREBOARD', durationMs: ms(secs.scoreboard) })
  if (show.tables) {
    for (const table of tables) {
      for (const page of paginatePivot(table, config.itemsPerPage)) {
        out.push({ type: 'TABLE', durationMs: ms(secs.table), data: page })
      }
    }
  }
  if (show.ad && hasAd) out.push({ type: 'AD', durationMs: ms(secs.ad) })
  if (out.length === 0) out.push({ type: 'SCOREBOARD', durationMs: ms(secs.scoreboard) })
  return out
}
