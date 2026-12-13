import { Payload } from 'payload'

import { getEventSettings } from '@/utilities/events/getEventSettings'
import { getParticipantEventId } from '@/utilities/events/getParticipantEventId'

/**
 * Calculate total points for a participant using Payload Local API
 * This is a server-side utility function
 */
export async function calculateParticipantPoints(
  payload: Payload,
  participantId: string,
): Promise<number> {
  try {
    // Get settings for point system
    const eventId = await getParticipantEventId(payload, participantId)
    const settings = await getEventSettings(payload, eventId)

    // Get point values from settings (with defaults)
    const pointsSystem = settings.pointsSystem || {}
    const firstPlacePoints = {
      group: pointsSystem.firstPlace?.groupItem || 10,
      individual: pointsSystem.firstPlace?.individualItem || 5,
    }
    const secondPlacePoints = {
      group: pointsSystem.secondPlace?.groupItem || 5,
      individual: pointsSystem.secondPlace?.individualItem || 2,
    }
    const thirdPlacePoints = {
      group: pointsSystem.thirdPlace?.groupItem || 1,
      individual: pointsSystem.thirdPlace?.individualItem || 1,
    }

    // Find all competition items where this participant placed
    const { docs: competitionItems } = await payload.find({
      collection: 'competitionItems',
      where: {
        and: [
          { tenant: { equals: eventId } },
          {
            or: [
              { 'results.First': { equals: participantId } },
              { 'results.Second': { equals: participantId } },
              { 'results.Third': { equals: participantId } },
            ],
          },
        ],
      },
      depth: 0,
    })

    // Calculate points
    let totalPoints = 0

    competitionItems.forEach((item) => {
      const results = item.results as any
      const itemType = item.type // 'group' or 'individual'

      const firstId = results?.First
      const secondId = results?.Second
      const thirdId = results?.Third

      if (firstId === participantId) {
        totalPoints += itemType === 'group' ? firstPlacePoints.group : firstPlacePoints.individual
      }

      if (secondId === participantId) {
        totalPoints += itemType === 'group' ? secondPlacePoints.group : secondPlacePoints.individual
      }

      if (thirdId === participantId) {
        totalPoints += itemType === 'group' ? thirdPlacePoints.group : thirdPlacePoints.individual
      }
    })

    return totalPoints
  } catch (error) {
    console.error('Error calculating participant points:', error)
    return 0
  }
}
