import type { Payload } from 'payload'

import type { Event } from '@/payload-types'

/** Resolves the event (tenant) a participant belongs to. Throws if the participant has none. */
export const getParticipantEventId = async (
  payload: Payload,
  participantId: string,
): Promise<Event['id']> => {
  const participant = await payload.findByID({
    collection: 'participants',
    id: participantId,
    depth: 0,
    select: { tenant: true },
  })
  const tenant = participant.tenant as Event | Event['id'] | null | undefined
  const eventId = typeof tenant === 'object' && tenant !== null ? tenant.id : tenant
  if (!eventId) throw new Error(`Participant ${participantId} does not belong to an event`)
  return eventId
}
