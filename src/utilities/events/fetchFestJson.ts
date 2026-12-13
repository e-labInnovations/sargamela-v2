/**
 * Raised when a `/api/fest/*` endpoint answers 404 `{ error: 'no-event' | 'no-event-settings' }`,
 * i.e. the request resolved to no event (or an event without settings). Callers show the
 * no-event message instead of an error/spinner and must not retry.
 */
export class NoEventError extends Error {
  constructor(reason: string) {
    super(`No current event (${reason})`)
    this.name = 'NoEventError'
  }
}

/** react-query `retry` option: retry transient failures but never a missing event. */
export const retryUnlessNoEvent = (failureCount: number, error: unknown): boolean =>
  !(error instanceof NoEventError) && failureCount < 3

export const fetchFestJson = async <T>(url: string, what: string): Promise<T> => {
  const response = await fetch(url)
  if (response.status === 404) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    if (body?.error === 'no-event' || body?.error === 'no-event-settings') {
      throw new NoEventError(body.error)
    }
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch ${what}: ${response.statusText}`)
  }
  return response.json() as Promise<T>
}
