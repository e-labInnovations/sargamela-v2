import type {
  ScoreboardResponse,
  DetailedResponse,
  FullDetailsResponse,
  PivotTableData,
} from '../types'
import { fetchFestJson } from '@/utilities/events/fetchFestJson'

const API_BASE = '/api/fest'

/**
 * Fest API Service
 * Handles all API calls to the fest endpoints
 */
export const festService = {
  /**
   * Get scoreboard data with participant scores and breakdown
   * Endpoint: GET /api/fest/scoreboard
   */
  async getScoreboard(): Promise<ScoreboardResponse> {
    return fetchFestJson<ScoreboardResponse>(`${API_BASE}/scoreboard`, 'scoreboard')
  },

  /**
   * Get detailed pivot table data grouped by categories
   * Endpoint: GET /api/fest/detailed-scoreboard
   */
  async getDetailedScoreboard(): Promise<PivotTableData[]> {
    return fetchFestJson<PivotTableData[]>(`${API_BASE}/detailed-scoreboard`, 'detailed scoreboard')
  },

  /**
   * Get full detailed data including settings, items, and scoreboard
   * Endpoint: GET /api/fest/detailed
   *
   * Returns:
   * - settings: Settings of the current event
   * - competitionItems: All competition items with depth: 2
   * - participants: Participants with calculated scores
   * - pointsSystem: Points configuration
   * - detailedScoreboardData: Pivot table data grouped by categories
   */
  async getFullDetails(): Promise<FullDetailsResponse> {
    return fetchFestJson<FullDetailsResponse>(`${API_BASE}/detailed`, 'full details')
  },
}
