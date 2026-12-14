'use client'

import React, { useMemo, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Participant, PointsSystem } from '@/app/(frontend)/types'
import { Trophy, Medal, Award, ChevronDown, Users, User, Info } from 'lucide-react'
import { calculateRanks, type RankedItem } from '@/utilities/rankingUtils'

interface MobileScoreboardProps {
  participants: Participant[]
  pointsSystem?: PointsSystem
}

export const MobileScoreboard: React.FC<MobileScoreboardProps> = ({
  participants,
  pointsSystem,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [showScoringLegend, setShowScoringLegend] = useState(false)
  // Calculate ranks with tie support
  const rankedParticipants = useMemo(() => {
    return calculateRanks(participants, (p) => p.score)
  }, [participants])

  const getPositionStyle = (rank: number, score: number, isTied: boolean) => {
    // Only apply special styling if team has scored
    if (score === 0) {
      return {
        bg: 'bg-card',
        text: 'text-card-foreground',
        scoreColor: 'text-muted-foreground',
        icon: <Award className="w-5 h-5 text-muted-foreground" />,
      }
    }

    if (rank === 1) {
      return {
        bg: 'bg-linear-to-r/srgb from-primary to-primary-deep',
        text: 'text-primary-foreground',
        scoreColor: 'text-primary-foreground',
        icon: <Trophy className="w-6 h-6" />,
      }
    }
    // Rank 2 / 3 cards sit on the medal colours (bright in every theme), so they use dark text
    if (rank === 2) {
      return {
        bg: 'bg-silver',
        text: 'text-gold-foreground',
        scoreColor: 'text-gold-foreground',
        icon: <Medal className="w-6 h-6" />,
      }
    }
    if (rank === 3) {
      return {
        bg: 'bg-bronze',
        text: 'text-gold-foreground',
        scoreColor: 'text-gold-foreground',
        icon: <Medal className="w-6 h-6" />,
      }
    }
    return {
      bg: 'bg-card',
      text: 'text-card-foreground',
      scoreColor: 'text-primary',
      icon: <Award className="w-5 h-5 text-muted-foreground" />,
    }
  }

  const getGradeBadgeColor = (gradeKey: string) => {
    // Deliberate exception: per-grade categorical palette (white text on 600-level fills, readable in both modes)
    // Generate consistent colors based on grade key
    // Using a simple hash-based color generation
    const colors = [
      'bg-green-600 text-white',
      'bg-blue-600 text-white',
      'bg-purple-600 text-white',
      'bg-pink-600 text-white',
      'bg-indigo-600 text-white',
      'bg-red-600 text-white',
      'bg-orange-600 text-white',
      'bg-teal-600 text-white',
      'bg-cyan-600 text-white',
      'bg-primary text-primary-foreground',
    ]

    // Simple hash function
    let hash = 0
    for (let i = 0; i < gradeKey.length; i++) {
      hash = gradeKey.charCodeAt(i) + ((hash << 5) - hash)
    }
    const index = Math.abs(hash) % colors.length
    return colors[index]
  }

  return (
    <div className="w-full px-4 py-6">
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="bg-primary text-primary-foreground px-3 py-1 text-xs font-bold uppercase tracking-wider">
            Live
          </div>
          <h2 className="text-3xl font-display font-bold text-foreground">Leaderboard</h2>
        </div>
        <div className="h-1 w-20 bg-accent"></div>
      </div>

      {/* Scoring System Legend */}
      {pointsSystem && (
        <div className="mb-4">
          <button
            onClick={() => setShowScoringLegend(!showScoringLegend)}
            className="w-full flex items-center justify-between p-3 bg-muted rounded-lg border border-border hover:bg-muted/70 transition-colors"
          >
            <div className="flex items-center gap-2">
              <Info className="w-5 h-5 text-primary" />
              <span className="text-sm font-semibold text-foreground">Scoring System</span>
            </div>
            <ChevronDown
              className={`w-5 h-5 text-primary transition-transform ${showScoringLegend ? 'rotate-180' : ''}`}
            />
          </button>

          <AnimatePresence>
            {showScoringLegend && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden"
              >
                <div className="p-4 bg-background rounded-b-lg border border-t-0 border-border space-y-4">
                  {/* Position Points */}
                  <div>
                    <h4 className="text-xs font-bold uppercase text-foreground mb-3">
                      Position Points
                    </h4>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between p-3 bg-muted rounded-[0.25rem]">
                        <div className="flex items-center gap-2">
                          <Trophy className="w-5 h-5 text-gold" />
                          <span className="text-sm font-semibold text-foreground">1st Place</span>
                        </div>
                        <div className="flex gap-4 text-sm font-medium">
                          <span className="flex items-center gap-1 text-foreground">
                            <Users className="w-4 h-4" />
                            <strong className="text-foreground">
                              {pointsSystem.firstPlace.group}
                            </strong>{' '}
                            pts
                          </span>
                          <span className="flex items-center gap-1 text-foreground">
                            <User className="w-4 h-4" />
                            <strong className="text-foreground">
                              {pointsSystem.firstPlace.individual}
                            </strong>{' '}
                            pts
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between p-3 bg-muted rounded-[0.25rem]">
                        <div className="flex items-center gap-2">
                          <Medal className="w-5 h-5 text-muted-foreground" />
                          <span className="text-sm font-semibold text-foreground">2nd Place</span>
                        </div>
                        <div className="flex gap-4 text-sm font-medium">
                          <span className="flex items-center gap-1 text-foreground">
                            <Users className="w-4 h-4" />
                            <strong className="text-foreground">
                              {pointsSystem.secondPlace.group}
                            </strong>{' '}
                            pts
                          </span>
                          <span className="flex items-center gap-1 text-foreground">
                            <User className="w-4 h-4" />
                            <strong className="text-foreground">
                              {pointsSystem.secondPlace.individual}
                            </strong>{' '}
                            pts
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between p-3 bg-muted rounded-[0.25rem]">
                        <div className="flex items-center gap-2">
                          <Medal className="w-5 h-5 text-bronze" />
                          <span className="text-sm font-semibold text-foreground">3rd Place</span>
                        </div>
                        <div className="flex gap-4 text-sm font-medium">
                          <span className="flex items-center gap-1 text-foreground">
                            <Users className="w-4 h-4" />
                            <strong className="text-foreground">
                              {pointsSystem.thirdPlace.group}
                            </strong>{' '}
                            pts
                          </span>
                          <span className="flex items-center gap-1 text-foreground">
                            <User className="w-4 h-4" />
                            <strong className="text-foreground">
                              {pointsSystem.thirdPlace.individual}
                            </strong>{' '}
                            pts
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Grade Points */}
                  {pointsSystem.grades && pointsSystem.grades.length > 0 && (
                    <div>
                      <h4 className="text-xs font-bold uppercase text-foreground mb-3">
                        Grade Points
                      </h4>
                      <div className="space-y-2">
                        {pointsSystem.grades.map((grade) => (
                          <div
                            key={grade.key}
                            className="flex items-center justify-between p-3 bg-muted rounded-[0.25rem]"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-1 rounded-[0.25rem] text-sm font-bold uppercase ${getGradeBadgeColor(grade.key)}`}
                              >
                                {grade.label}
                              </span>
                            </div>
                            <div className="flex gap-4 text-sm font-medium">
                              <span className="flex items-center gap-1 text-foreground">
                                <Users className="w-4 h-4" />
                                <strong className="text-foreground">{grade.groupPoints}</strong> pts
                              </span>
                              <span className="flex items-center gap-1 text-foreground">
                                <User className="w-4 h-4" />
                                <strong className="text-foreground">
                                  {grade.individualPoints}
                                </strong>{' '}
                                pts
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t border-border">
                    <p className="text-sm text-foreground text-center font-medium">
                      <Users className="w-4 h-4 inline" /> = Group Item •{' '}
                      <User className="w-4 h-4 inline" /> = Individual Item
                    </p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      <div className="space-y-3">
        {rankedParticipants.map((rankedItem, index) => {
          const { item: participant, rank, displayRank, isTied } = rankedItem
          const style = getPositionStyle(rank, participant.score, isTied)
          const isTop3 = rank <= 3 && participant.score > 0
          const topScore = rankedParticipants[0]?.item.score || 0
          const isExpanded = expandedId === participant.id
          const hasBreakdown = participant.breakdown && participant.score > 0

          return (
            <motion.div
              key={participant.id}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: index * 0.05 }}
              className={`${style.bg} ${isTop3 ? style.text : ''} rounded-lg shadow-lg overflow-hidden ${
                !isTop3 && 'border-l-4 border-border'
              }`}
            >
              <button
                onClick={() => setExpandedId(isExpanded ? null : participant.id)}
                className="w-full p-4 text-left"
                disabled={!hasBreakdown}
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    {participant.score > 0 && (
                      <div
                        className={`text-2xl font-bold font-display ${
                          isTop3 ? 'text-current/80' : 'text-muted-foreground'
                        }`}
                      >
                        #{displayRank}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <h3 className={`text-xl font-malayalam font-bold ${style.text} truncate`}>
                        {participant.name}
                      </h3>
                      {rank === 1 && !isTied && participant.score > 0 && (
                        <div className="text-xs font-bold uppercase">Leading</div>
                      )}
                      {rank === 1 && isTied && participant.score > 0 && (
                        <div className="text-xs font-bold uppercase">
                          Tied for Lead
                        </div>
                      )}
                      {isTied && rank > 1 && participant.score > 0 && (
                        <div
                          className={`text-xs font-bold uppercase ${isTop3 ? 'text-current/80' : 'text-muted-foreground'}`}
                        >
                          Tied
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className={`text-3xl font-mono font-bold ${style.scoreColor}`}>
                        {participant.score}
                      </div>
                      <div
                        className={`text-xs uppercase ${isTop3 ? 'text-current/60' : 'text-muted-foreground'}`}
                      >
                        Points
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {style.icon}
                      {hasBreakdown && (
                        <ChevronDown
                          className={`w-5 h-5 transition-transform ${isExpanded ? 'rotate-180' : ''} ${
                            isTop3 ? 'text-current/60' : 'text-muted-foreground'
                          }`}
                        />
                      )}
                    </div>
                  </div>
                </div>
              </button>

              {!isTop3 && topScore > 0 && !isExpanded && (
                <div className="px-4 pb-4">
                  <div className="w-full bg-border h-1.5 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full transition-all duration-500"
                      style={{
                        width: `${(participant.score / topScore) * 100}%`,
                      }}
                    ></div>
                  </div>
                </div>
              )}

              {/* Expandable breakdown */}
              <AnimatePresence>
                {isExpanded && hasBreakdown && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className={`border-t ${isTop3 ? 'border-current/20' : 'border-border'}`}
                  >
                    <div className="p-4 space-y-4">
                      {/* Position medals */}
                      <div>
                        <div
                          className={`text-xs font-bold uppercase mb-2 ${isTop3 ? 'text-current/80' : 'text-muted-foreground'}`}
                        >
                          Position Awards
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <div
                            className={`text-center p-3 rounded-lg ${
                              isTop3 ? 'bg-current/10' : 'bg-muted'
                            }`}
                          >
                            <Trophy
                              className={`w-6 h-6 mx-auto mb-1 ${isTop3 ? 'text-current' : 'text-gold'}`}
                            />
                            <div className={`text-2xl font-bold ${style.text}`}>
                              {participant.breakdown?.first || 0}
                            </div>
                            <div
                              className={`text-xs ${isTop3 ? 'text-current/60' : 'text-muted-foreground'}`}
                            >
                              1st Place
                            </div>
                          </div>
                          <div
                            className={`text-center p-3 rounded-lg ${
                              isTop3 ? 'bg-current/10' : 'bg-muted'
                            }`}
                          >
                            <Medal
                              className={`w-6 h-6 mx-auto mb-1 ${isTop3 ? 'text-current' : 'text-silver'}`}
                            />
                            <div className={`text-2xl font-bold ${style.text}`}>
                              {participant.breakdown?.second || 0}
                            </div>
                            <div
                              className={`text-xs ${isTop3 ? 'text-current/60' : 'text-muted-foreground'}`}
                            >
                              2nd Place
                            </div>
                          </div>
                          <div
                            className={`text-center p-3 rounded-lg ${
                              isTop3 ? 'bg-current/10' : 'bg-muted'
                            }`}
                          >
                            <Medal
                              className={`w-6 h-6 mx-auto mb-1 ${isTop3 ? 'text-current' : 'text-bronze'}`}
                            />
                            <div className={`text-2xl font-bold ${style.text}`}>
                              {participant.breakdown?.third || 0}
                            </div>
                            <div
                              className={`text-xs ${isTop3 ? 'text-current/60' : 'text-muted-foreground'}`}
                            >
                              3rd Place
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Grade breakdown */}
                      {participant.breakdown?.grades && participant.breakdown.grades.length > 0 && (
                        <div>
                          <div
                            className={`text-xs font-bold uppercase mb-2 ${isTop3 ? 'text-current/80' : 'text-muted-foreground'}`}
                          >
                            Grade Awards
                          </div>
                          <div className="space-y-2">
                            {participant.breakdown.grades.map((gradeEntry) => {
                              const hasGroup = gradeEntry.byType.group > 0
                              const hasIndividual = gradeEntry.byType.individual > 0

                              return (
                                <div key={gradeEntry.grade}>
                                  {hasGroup && (
                                    <div
                                      className={`flex items-center gap-2 p-2 rounded-lg ${
                                        isTop3 ? 'bg-current/10' : 'bg-muted'
                                      }`}
                                    >
                                      <Users
                                        className={`w-4 h-4 shrink-0 ${isTop3 ? 'text-current/60' : 'text-muted-foreground'}`}
                                      />
                                      <span
                                        className={`text-xs font-semibold shrink-0 ${isTop3 ? 'text-current/80' : 'text-foreground'}`}
                                      >
                                        Group
                                      </span>
                                      <span
                                        className={`text-xs ${isTop3 ? 'text-current/60' : 'text-muted-foreground'}`}
                                      >
                                        -
                                      </span>
                                      <span
                                        className={`px-2 py-0.5 rounded-[0.25rem] text-xs font-semibold uppercase ${getGradeBadgeColor(gradeEntry.grade)}`}
                                      >
                                        {gradeEntry.gradeLabel}
                                      </span>
                                      <span className={`text-sm font-bold ${style.text}`}>
                                        ×{gradeEntry.byType.group}
                                      </span>
                                      <span
                                        className={`text-sm font-bold ml-auto ${isTop3 ? 'text-current' : 'text-primary'}`}
                                      >
                                        {gradeEntry.points.group} pts
                                      </span>
                                    </div>
                                  )}
                                  {hasIndividual && (
                                    <div
                                      className={`flex items-center gap-2 p-2 rounded-lg ${
                                        isTop3 ? 'bg-current/10' : 'bg-muted'
                                      }`}
                                    >
                                      <User
                                        className={`w-4 h-4 shrink-0 ${isTop3 ? 'text-current/60' : 'text-muted-foreground'}`}
                                      />
                                      <span
                                        className={`text-xs font-semibold shrink-0 ${isTop3 ? 'text-current/80' : 'text-foreground'}`}
                                      >
                                        Individual
                                      </span>
                                      <span
                                        className={`text-xs ${isTop3 ? 'text-current/60' : 'text-muted-foreground'}`}
                                      >
                                        -
                                      </span>
                                      <span
                                        className={`px-2 py-0.5 rounded-[0.25rem] text-xs font-semibold uppercase ${getGradeBadgeColor(gradeEntry.grade)}`}
                                      >
                                        {gradeEntry.gradeLabel}
                                      </span>
                                      <span className={`text-sm font-bold ${style.text}`}>
                                        ×{gradeEntry.byType.individual}
                                      </span>
                                      <span
                                        className={`text-sm font-bold ml-auto ${isTop3 ? 'text-current' : 'text-primary'}`}
                                      >
                                        {gradeEntry.points.individual} pts
                                      </span>
                                    </div>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )}

                      {/* Group vs Individual summary */}
                      <div>
                        <div
                          className={`text-xs font-bold uppercase mb-2 ${isTop3 ? 'text-current/80' : 'text-muted-foreground'}`}
                        >
                          Competition Type Summary
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {/* Group Summary */}
                          <div
                            className={`p-3 rounded-lg ${isTop3 ? 'bg-current/10' : 'bg-muted'}`}
                          >
                            <div className="flex items-center gap-2 mb-2">
                              <Users
                                className={`w-4 h-4 ${isTop3 ? 'text-current/60' : 'text-muted-foreground'}`}
                              />
                              <span
                                className={`text-xs font-semibold ${isTop3 ? 'text-current/80' : 'text-foreground'}`}
                              >
                                Group
                              </span>
                            </div>
                            <div className="space-y-1">
                              <div className="flex justify-between items-center">
                                <span
                                  className={`text-xs ${isTop3 ? 'text-current/60' : 'text-muted-foreground'}`}
                                >
                                  🥇 1st
                                </span>
                                <span className={`text-sm font-bold ${style.text}`}>
                                  {participant.breakdown?.firstByType.group || 0}
                                </span>
                              </div>
                              <div className="flex justify-between items-center">
                                <span
                                  className={`text-xs ${isTop3 ? 'text-current/60' : 'text-muted-foreground'}`}
                                >
                                  🥈 2nd
                                </span>
                                <span className={`text-sm font-bold ${style.text}`}>
                                  {participant.breakdown?.secondByType.group || 0}
                                </span>
                              </div>
                              <div className="flex justify-between items-center">
                                <span
                                  className={`text-xs ${isTop3 ? 'text-current/60' : 'text-muted-foreground'}`}
                                >
                                  🥉 3rd
                                </span>
                                <span className={`text-sm font-bold ${style.text}`}>
                                  {participant.breakdown?.thirdByType.group || 0}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Individual Summary */}
                          <div
                            className={`p-3 rounded-lg ${isTop3 ? 'bg-current/10' : 'bg-muted'}`}
                          >
                            <div className="flex items-center gap-2 mb-2">
                              <User
                                className={`w-4 h-4 ${isTop3 ? 'text-current/60' : 'text-muted-foreground'}`}
                              />
                              <span
                                className={`text-xs font-semibold ${isTop3 ? 'text-current/80' : 'text-foreground'}`}
                              >
                                Individual
                              </span>
                            </div>
                            <div className="space-y-1">
                              <div className="flex justify-between items-center">
                                <span
                                  className={`text-xs ${isTop3 ? 'text-current/60' : 'text-muted-foreground'}`}
                                >
                                  🥇 1st
                                </span>
                                <span className={`text-sm font-bold ${style.text}`}>
                                  {participant.breakdown?.firstByType.individual || 0}
                                </span>
                              </div>
                              <div className="flex justify-between items-center">
                                <span
                                  className={`text-xs ${isTop3 ? 'text-current/60' : 'text-muted-foreground'}`}
                                >
                                  🥈 2nd
                                </span>
                                <span className={`text-sm font-bold ${style.text}`}>
                                  {participant.breakdown?.secondByType.individual || 0}
                                </span>
                              </div>
                              <div className="flex justify-between items-center">
                                <span
                                  className={`text-xs ${isTop3 ? 'text-current/60' : 'text-muted-foreground'}`}
                                >
                                  🥉 3rd
                                </span>
                                <span className={`text-sm font-bold ${style.text}`}>
                                  {participant.breakdown?.thirdByType.individual || 0}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          )
        })}
      </div>
    </div>
  )
}
