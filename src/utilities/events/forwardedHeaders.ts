/** First entry of a possibly comma-separated header value (chained proxies), trimmed. */
const firstEntry = (value: string | null): string | null => {
  if (!value) return null
  const first = value.split(',')[0]?.trim()
  return first ? first : null
}

/** Host the client used: `x-forwarded-host` (first entry) before `host`. */
export const getRequestHost = (headers: Headers): string | null =>
  firstEntry(headers.get('x-forwarded-host')) ?? firstEntry(headers.get('host'))

/** Protocol the client used: `x-forwarded-proto` (first entry), lowercased, or null. */
export const getForwardedProto = (headers: Headers): string | null =>
  firstEntry(headers.get('x-forwarded-proto'))?.toLowerCase() ?? null
