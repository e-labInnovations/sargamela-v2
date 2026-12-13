'use client'

import React, { useState, useEffect, useMemo, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { Layout } from '../../../components/LivePage/Layout'
import { IntroSlide } from '../../../components/LivePage/IntroSlide'
import { ScoreboardSlide } from '../../../components/LivePage/ScoreboardSlide'
import { PivotTableSlide } from '../../../components/LivePage/PivotTableSlide'
import { FlashNewsSlide } from '../../../components/LivePage/FlashNewsSlide'
import { AdSlide } from '../../../components/LivePage/AdSlide'
import { URGENT_FLASH_NEWS } from '../constants'
import { AnimatePresence, motion } from 'framer-motion'
import {
  useAllCategoriesData,
  useScoreboardParticipants,
  useGeneralData,
  useFullFestData,
  festQueryKeys,
} from '../hooks/useFestData'
import { useQueryClient } from '@tanstack/react-query'
import { PivotTableData } from '@/types/common'
import { NoEventError } from '@/utilities/events/fetchFestJson'
import { PreviewBar } from '@/components/PreviewBar'
import NoEvent from '@/app/(frontend)/no-event'

// Configure durations for each slide in milliseconds
const DURATIONS = {
  INTRO: 5000,
  SCOREBOARD: 10000,
  TABLE: 20000, // Increased to allow time for auto-scrolling columns
  FLASH: 6000,
  AD: 8000, // 8 seconds for advertisement
}

const LivePageContent: React.FC = () => {
  const searchParams = useSearchParams()
  const slideParam = searchParams.get('slide')

  const [viewIndex, setViewIndex] = useState(0)
  const queryClient = useQueryClient()

  // Calculate refetch interval: 1 minute minimum
  const generalRefetchInterval = 60 * 1000 // 60 seconds

  // Same query the hooks below share; used to detect "no current event" (API 404)
  const { data: festData, error: festError } = useFullFestData()

  // Fetch all categories data using TanStack Query
  const categoriesData = useAllCategoriesData()
  const { participants, isLoading: scoreboardLoading } = useScoreboardParticipants()
  const { data: generalData, isLoading: generalLoading } = useGeneralData(generalRefetchInterval)

  // Use real data from Fest API
  const displayParticipants = participants
  // Only show flash news if there's actual content (not empty string)
  const flashNewsContent =
    typeof generalData?.flashNews === 'string'
      ? generalData.flashNews.trim() || URGENT_FLASH_NEWS
      : URGENT_FLASH_NEWS
  const adImageUrl = generalData?.adImageUrl || ''
  const scrollNews = generalData?.scrollNews || []
  const introSlide = generalData?.introSlide
  const participantLabel = generalData?.participantLabel || 'മദ്രസ'

  // Construct the sequence of views dynamically from fetched data
  // 0: Intro
  // 1: Scoreboard
  // 2+: Tables (dynamic based on categories)
  // N: Flash News (Conditional)
  // N+1: Ad (Conditional)
  const views = useMemo(() => {
    const sequence: Array<{
      type: string
      data?: PivotTableData
      index?: number
    }> = [{ type: 'INTRO' }]

    // Only add Flash News slide if there's actual content
    if (flashNewsContent && flashNewsContent.trim().length > 0) {
      sequence.push({ type: 'FLASH' })
    }

    sequence.push({ type: 'SCOREBOARD' })

    // Add category tables dynamically from API data
    if (categoriesData.categories && categoriesData.categories.length > 0) {
      categoriesData.categories.forEach((category, index) => {
        sequence.push({
          type: 'TABLE',
          data: category,
          index: index + 1,
        })
      })
    }

    // Add Ad slide at the end if there's an ad image
    if (adImageUrl && adImageUrl.length > 0) {
      sequence.push({ type: 'AD' })
    }

    return sequence
  }, [flashNewsContent, adImageUrl, categoriesData.categories])

  // Reset viewIndex if it's out of bounds (e.g., Flash News removed)
  useEffect(() => {
    if (viewIndex >= views.length && views.length > 0) {
      setViewIndex(0)
    }
  }, [views.length, viewIndex])

  // Handle slide query parameter to jump to specific slide
  useEffect(() => {
    if (slideParam && views.length > 0) {
      const slideIndex = parseInt(slideParam, 10)
      if (!isNaN(slideIndex) && slideIndex >= 0 && slideIndex < views.length) {
        setViewIndex(slideIndex)
      }
    }
  }, [slideParam, views.length])

  useEffect(() => {
    // Don't auto-advance if slide query parameter is present
    if (slideParam) {
      return
    }

    const currentViewConfig = views[viewIndex]

    let duration = 1000
    if (currentViewConfig.type === 'INTRO') duration = DURATIONS.INTRO
    else if (currentViewConfig.type === 'SCOREBOARD') duration = DURATIONS.SCOREBOARD
    else if (currentViewConfig.type === 'TABLE') duration = DURATIONS.TABLE
    else if (currentViewConfig.type === 'FLASH') {
      duration = DURATIONS.FLASH
      // Refetch general data when Flash News completes
      const refetchTimer = setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: festQueryKeys.fullDetails() })
      }, duration - 500) // Refetch 500ms before transitioning
    } else if (currentViewConfig.type === 'AD') {
      duration = DURATIONS.AD
    }

    const timer = setTimeout(() => {
      setViewIndex((prev) => (prev + 1) % views.length)
    }, duration)

    return () => {
      clearTimeout(timer)
    }
  }, [viewIndex, views, queryClient, slideParam])

  // No longer needed - scores update automatically via TanStack Query refetch

  // Log data when it's fetched (for debugging)
  useEffect(() => {
    if (!categoriesData.isLoading && !categoriesData.isError) {
      console.log('Categories Data:', categoriesData.categories)
    }

    // Debug scroll news
    if (generalData) {
      console.log('General Data:', {
        scrollNews: generalData.scrollNews,
        flashNews: generalData.flashNews,
        programStatus: generalData.programStatus,
      })
    }
  }, [categoriesData.isLoading, categoriesData.isError, categoriesData.categories, generalData])

  const currentView = views[viewIndex]

  if (festError instanceof NoEventError) {
    return <NoEvent />
  }

  return (
    <Layout scrollNews={scrollNews}>
      {festData?.preview && <PreviewBar eventName={festData.preview.eventName} />}
      <AnimatePresence mode="wait">
        <motion.div
          key={viewIndex}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.5 }}
          className="grow flex flex-col h-full w-full"
        >
          {currentView.type === 'INTRO' && <IntroSlide {...introSlide} />}
          {currentView.type === 'SCOREBOARD' && (
            <ScoreboardSlide participants={displayParticipants} />
          )}
          {currentView.type === 'TABLE' && currentView.data && (
            <PivotTableSlide
              data={currentView.data}
              pageIndex={currentView.index ?? 0}
              participantLabel={participantLabel}
              pointsSystem={generalData?.pointsSystem}
            />
          )}
          {currentView.type === 'FLASH' && <FlashNewsSlide content={flashNewsContent} />}
          {currentView.type === 'AD' && <AdSlide imageUrl={adImageUrl} />}
        </motion.div>
      </AnimatePresence>
    </Layout>
  )
}

const LivePage: React.FC = () => {
  return (
    <Suspense
      fallback={<div className="flex items-center justify-center h-screen">Loading...</div>}
    >
      <LivePageContent />
    </Suspense>
  )
}

export default LivePage
