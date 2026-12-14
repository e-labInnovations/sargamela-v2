'use client'

import React, { useState, useEffect, useMemo, useRef, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'
import { useQueryClient } from '@tanstack/react-query'

import { Layout } from '@/components/LivePage/Layout'
import { IntroSlide } from '@/components/LivePage/IntroSlide'
import { ScoreboardSlide } from '@/components/LivePage/ScoreboardSlide'
import { PivotTableSlide } from '@/components/LivePage/PivotTableSlide'
import { FlashNewsSlide } from '@/components/LivePage/FlashNewsSlide'
import { AdSlide } from '@/components/LivePage/AdSlide'
import { ResultAnnouncement } from '@/components/LivePage/ResultAnnouncement'
import { PreviewBar } from '@/components/PreviewBar'
import NoEvent from '@/app/(frontend)/no-event'
import { findNewResults, toResultSnapshots, type ResultSnapshot } from '@/live/announcements'
import { resolveLiveScreen } from '@/live/config'
import { buildLiveSequence } from '@/live/sequence'
import { NoEventError } from '@/utilities/events/fetchFestJson'
import { URGENT_FLASH_NEWS } from '../constants'
import {
  useAllCategoriesData,
  useScoreboardParticipants,
  useGeneralData,
  useFullFestData,
  festQueryKeys,
} from '../hooks/useFestData'

const LivePageContent: React.FC = () => {
  const searchParams = useSearchParams()
  const slideParam = searchParams.get('slide')
  const queryClient = useQueryClient()

  const [viewIndex, setViewIndex] = useState(0)

  // Same query the hooks below share; also the source of settings and item results.
  const { data: festData, error: festError } = useFullFestData()
  const categoriesData = useAllCategoriesData()
  const { participants } = useScoreboardParticipants()
  const { data: generalData } = useGeneralData(60 * 1000)

  const config = useMemo(
    () => resolveLiveScreen(festData?.settings?.liveScreen),
    [festData?.settings?.liveScreen],
  )

  const flashNewsContent =
    typeof generalData?.flashNews === 'string'
      ? generalData.flashNews.trim() || URGENT_FLASH_NEWS
      : URGENT_FLASH_NEWS
  const adImageUrl = generalData?.adImageUrl || ''
  const scrollNews = generalData?.scrollNews || []
  const introSlide = generalData?.introSlide
  const participantLabel = generalData?.participantLabel || 'മദ്രസ'

  const views = useMemo(
    () =>
      buildLiveSequence({
        config,
        tables: categoriesData.categories ?? [],
        hasFlash: flashNewsContent.trim().length > 0,
        hasAd: adImageUrl.length > 0,
      }),
    [config, categoriesData.categories, flashNewsContent, adImageUrl],
  )

  // ---- "Result announced": compare each refresh with the previous one.
  const previousResults = useRef<ResultSnapshot[] | null>(null)
  const [announceQueue, setAnnounceQueue] = useState<ResultSnapshot[]>([])
  useEffect(() => {
    if (!festData?.competitionItems) return
    const next = toResultSnapshots(festData.competitionItems)
    const fresh = findNewResults(previousResults.current, next)
    previousResults.current = next
    if (fresh.length > 0 && config.announceResults) {
      setAnnounceQueue((q) => [...q, ...fresh.filter((f) => !q.some((x) => x.id === f.id))])
    }
  }, [festData?.competitionItems, config.announceResults])

  const announcing = announceQueue[0] ?? null
  useEffect(() => {
    if (!announcing) return
    const timer = setTimeout(
      () => setAnnounceQueue((q) => q.slice(1)),
      config.announceSeconds * 1000,
    )
    return () => clearTimeout(timer)
  }, [announcing, config.announceSeconds])

  // ---- Rotation.
  const safeIndex = viewIndex < views.length ? viewIndex : 0
  const currentView = views[safeIndex]!

  useEffect(() => {
    if (viewIndex >= views.length && views.length > 0) setViewIndex(0)
  }, [views.length, viewIndex])

  // `?slide=N` pins one slide (for checking a layout on the screen).
  useEffect(() => {
    if (!slideParam) return
    const n = parseInt(slideParam, 10)
    if (!isNaN(n) && n >= 0 && n < views.length) setViewIndex(n)
  }, [slideParam, views.length])

  useEffect(() => {
    if (slideParam || announcing) return
    const { durationMs, type } = currentView
    const timers: ReturnType<typeof setTimeout>[] = []
    if (type === 'FLASH') {
      // Pick up edited flash news just before leaving the slide.
      timers.push(
        setTimeout(
          () => queryClient.invalidateQueries({ queryKey: festQueryKeys.fullDetails() }),
          Math.max(0, durationMs - 500),
        ),
      )
    }
    timers.push(setTimeout(() => setViewIndex((i) => (i + 1) % views.length), durationMs))
    return () => timers.forEach(clearTimeout)
  }, [currentView, views.length, queryClient, slideParam, announcing])

  if (festError instanceof NoEventError) {
    return <NoEvent />
  }

  const slideKey =
    currentView.type === 'TABLE'
      ? `TABLE-${currentView.data.title}-${currentView.data.page}`
      : `${currentView.type}-${safeIndex}`

  return (
    <Layout scrollNews={scrollNews}>
      {festData?.preview && <PreviewBar eventName={festData.preview.eventName} />}
      <AnimatePresence mode="wait">
        <motion.div
          key={slideKey}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.5 }}
          className="grow flex flex-col h-full w-full"
        >
          {currentView.type === 'INTRO' && <IntroSlide {...introSlide} />}
          {currentView.type === 'SCOREBOARD' && <ScoreboardSlide participants={participants} />}
          {currentView.type === 'TABLE' && (
            <PivotTableSlide data={currentView.data} participantLabel={participantLabel} />
          )}
          {currentView.type === 'FLASH' && <FlashNewsSlide content={flashNewsContent} />}
          {currentView.type === 'AD' && <AdSlide imageUrl={adImageUrl} />}
        </motion.div>
      </AnimatePresence>
      <AnimatePresence>
        {announcing && (
          <ResultAnnouncement
            key={announcing.id + (announcing.first ?? '')}
            result={announcing}
            queued={announceQueue.length - 1}
          />
        )}
      </AnimatePresence>
    </Layout>
  )
}

const LivePage: React.FC = () => (
  <Suspense fallback={<div className="flex items-center justify-center h-screen">Loading...</div>}>
    <LivePageContent />
  </Suspense>
)

export default LivePage
