/** Shared by the dashboard's "New event" card and the event edit view's clone button. */

export const slugify = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

export const CLONE_ERROR_MESSAGES: Record<string, string> = {
  'slug-taken': 'An event with that slug already exists.',
  'invalid-slug': 'The slug may only contain lowercase letters, numbers and hyphens.',
  'name-required': 'A name is required.',
  'invalid-description': 'The description must be text.',
  'clone-failed': 'Cloning failed. Nothing was created.',
}

export type CloneResult = { ok: true; id: string } | { ok: false; message: string }

/** POSTs to the clone endpoint (super admins only) and maps its error codes to messages. */
export async function cloneEvent(
  sourceId: string,
  name: string,
  slug: string,
  description?: string,
): Promise<CloneResult> {
  try {
    const res = await fetch(`/api/events/${sourceId}/clone`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, slug, ...(description ? { description } : {}) }),
    })
    const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string }
    if (!res.ok || !body.id) {
      return { ok: false, message: CLONE_ERROR_MESSAGES[body.error ?? ''] ?? 'Cloning failed.' }
    }
    return { ok: true, id: body.id }
  } catch {
    return { ok: false, message: 'Cloning failed.' }
  }
}

/** Selects an event in the admin's event picker, then opens a page with a full reload. */
export function openWithEventSelected(eventId: string, href: string): void {
  document.cookie = `payload-tenant=${encodeURIComponent(eventId)}; path=/; SameSite=Lax`
  window.location.assign(href)
}
