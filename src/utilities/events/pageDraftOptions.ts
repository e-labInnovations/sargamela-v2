import { canAccessEvent } from '@/access/roles'
import type { User } from '@/payload-types'

/**
 * How the public site queries an event's pages. Draft content (read with access bypassed)
 * is only served when draft mode is on AND the logged-in user can access the event;
 * everyone else gets the published pages under normal access control.
 */
export const pageDraftOptions = ({
  draftEnabled,
  user,
  eventId,
}: {
  draftEnabled: boolean
  user: User | null | undefined
  eventId: string
}): { draft: boolean; overrideAccess: boolean } =>
  draftEnabled && user && canAccessEvent(user, eventId)
    ? { draft: true, overrideAccess: true }
    : { draft: false, overrideAccess: false }
