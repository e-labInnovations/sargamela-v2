import { Payload } from 'payload'

import { getEventSettings } from '@/utilities/events/getEventSettings'
import { getParticipantEventId } from '@/utilities/events/getParticipantEventId'

export interface ParticipantPointsBreakdown {
  total: number
  first: number
  second: number
  third: number
}

/**
 * Calculate points breakdown for a participant using Payload Local API
 * Returns total points and counts for each position
 */
export async function calculateParticipantPointsBreakdown(
  payload: Payload,
  participantId: string,
): Promise<ParticipantPointsBreakdown> {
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

    // Calculate points and counts
    let totalPoints = 0
    let firstCount = 0
    let secondCount = 0
    let thirdCount = 0

    competitionItems.forEach((item) => {
      const results = item.results as any
      const itemType = item.type // 'group' or 'individual'

      const firstId = results?.First
      const secondId = results?.Second
      const thirdId = results?.Third

      if (firstId === participantId) {
        firstCount++
        totalPoints += itemType === 'group' ? firstPlacePoints.group : firstPlacePoints.individual
      }

      if (secondId === participantId) {
        secondCount++
        totalPoints += itemType === 'group' ? secondPlacePoints.group : secondPlacePoints.individual
      }

      if (thirdId === participantId) {
        thirdCount++
        totalPoints += itemType === 'group' ? thirdPlacePoints.group : thirdPlacePoints.individual
      }
    })

    return {
      total: totalPoints,
      first: firstCount,
      second: secondCount,
      third: thirdCount,
    }
  } catch (error) {
    console.error('Error calculating participant points breakdown:', error)
    return {
      total: 0,
      first: 0,
      second: 0,
      third: 0,
    }
  }
}
