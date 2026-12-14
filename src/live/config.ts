/** Live screen settings per event (Event Settings → Live Display Settings → Live screen). */

export type LiveSlideKey = 'intro' | 'flash' | 'scoreboard' | 'tables' | 'ad'

export type LiveScreenConfig = {
  /** Seconds each slide stays up. `table` is per page of the results grid. */
  slideSeconds: { intro: number; flash: number; scoreboard: number; table: number; ad: number }
  showSlides: Record<LiveSlideKey, boolean>
  /** Competition items (columns) per page of a category's results grid. */
  itemsPerPage: number
  /** Show a full-screen card when an item gets its first place. */
  announceResults: boolean
  announceSeconds: number
}

export const LIVE_DEFAULTS: LiveScreenConfig = {
  slideSeconds: { intro: 6, flash: 8, scoreboard: 12, table: 12, ad: 8 },
  showSlides: { intro: true, flash: true, scoreboard: true, tables: true, ad: true },
  itemsPerPage: 6,
  announceResults: true,
  announceSeconds: 10,
}

export const LIVE_LIMITS = {
  slideSeconds: { min: 3, max: 120 },
  itemsPerPage: { min: 2, max: 12 },
  announceSeconds: { min: 4, max: 60 },
} as const

const num = (value: unknown, fallback: number, { min, max }: { min: number; max: number }) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

const bool = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback)

type Raw = {
  slideSeconds?: Partial<Record<keyof LiveScreenConfig['slideSeconds'], unknown>> | null
  showSlides?: Partial<Record<LiveSlideKey, unknown>> | null
  itemsPerPage?: unknown
  announceResults?: unknown
  announceSeconds?: unknown
}

/** Complete config from the stored group: missing or invalid values fall back to defaults. */
export const resolveLiveScreen = (raw: Raw | null | undefined): LiveScreenConfig => {
  const d = LIVE_DEFAULTS
  const s = raw?.slideSeconds ?? {}
  const show = raw?.showSlides ?? {}
  const secs = (key: keyof LiveScreenConfig['slideSeconds']) =>
    num(s[key], d.slideSeconds[key], LIVE_LIMITS.slideSeconds)
  const on = (key: LiveSlideKey) => bool(show[key], d.showSlides[key])
  return {
    slideSeconds: {
      intro: secs('intro'),
      flash: secs('flash'),
      scoreboard: secs('scoreboard'),
      table: secs('table'),
      ad: secs('ad'),
    },
    showSlides: {
      intro: on('intro'),
      flash: on('flash'),
      scoreboard: on('scoreboard'),
      tables: on('tables'),
      ad: on('ad'),
    },
    itemsPerPage: num(raw?.itemsPerPage, d.itemsPerPage, LIVE_LIMITS.itemsPerPage),
    announceResults: bool(raw?.announceResults, d.announceResults),
    announceSeconds: num(raw?.announceSeconds, d.announceSeconds, LIVE_LIMITS.announceSeconds),
  }
}
