/** What the live screen remembers about an item's results between refreshes. */
export type ResultSnapshot = {
  id: string
  title: string
  category: string
  type: 'group' | 'individual'
  /** Participant names, or null when the place is empty. */
  first: string | null
  second: string | null
  third: string | null
}

/**
 * Items to announce: those whose first place appeared or changed since the previous load.
 * The first load (`previous` null) announces nothing, so opening the screen mid-fest is quiet.
 */
export const findNewResults = (
  previous: ResultSnapshot[] | null,
  next: ResultSnapshot[],
): ResultSnapshot[] => {
  if (!previous) return []
  const before = new Map(previous.map((s) => [s.id, s.first]))
  return next.filter((s) => s.first !== null && before.get(s.id) !== s.first)
}

const nameOf = (value: unknown): string | null => {
  if (value && typeof value === 'object' && 'name' in value) {
    const name = (value as { name?: unknown }).name
    return typeof name === 'string' && name !== '' ? name : null
  }
  return null
}

/** Snapshots from `/api/fest/detailed` competition items (results and category populated). */
export const toResultSnapshots = (items: unknown[] | undefined): ResultSnapshot[] => {
  if (!Array.isArray(items)) return []
  const out: ResultSnapshot[] = []
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as {
      id?: unknown
      title?: unknown
      type?: unknown
      category?: unknown
      results?: { First?: unknown; Second?: unknown; Third?: unknown } | null
    }
    if (typeof item.id !== 'string' && typeof item.id !== 'number') continue
    out.push({
      id: String(item.id),
      title: typeof item.title === 'string' ? item.title : '',
      category: nameOf(item.category) ?? '',
      type: item.type === 'group' ? 'group' : 'individual',
      first: nameOf(item.results?.First),
      second: nameOf(item.results?.Second),
      third: nameOf(item.results?.Third),
    })
  }
  return out
}
