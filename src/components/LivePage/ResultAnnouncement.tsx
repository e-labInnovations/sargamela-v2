'use client'

import React from 'react'
import { motion } from 'framer-motion'

import type { ResultSnapshot } from '@/live/announcements'

const PLACES = [
  { key: 'first', label: '1st', medal: '🥇', ring: 'ring-[#FFD700]' },
  { key: 'second', label: '2nd', medal: '🥈', ring: 'ring-[#C0C0C0]' },
  { key: 'third', label: '3rd', medal: '🥉', ring: 'ring-[#CD7F32]' },
] as const

/** Full-screen "result announced" card, shown over the rotation when an item gets its winner. */
export const ResultAnnouncement: React.FC<{ result: ResultSnapshot; queued: number }> = ({
  result,
  queued,
}) => {
  const places = PLACES.filter((p) => result[p.key])

  return (
    <motion.div
      key={result.id + (result.first ?? '')}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.4 }}
      className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-linear-to-br/srgb from-news-dark via-black to-black text-white p-12 overflow-hidden"
    >
      <motion.div
        initial={{ y: -40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.1 }}
        className="bg-news-red text-white font-display font-bold text-3xl tracking-[0.3em] uppercase px-8 py-2 skew-x-[-10deg] shadow-lg"
      >
        <div className="skew-x-[10deg]">Result announced</div>
      </motion.div>

      <motion.h1
        initial={{ scale: 0.85, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ delay: 0.25, type: 'spring', bounce: 0.35 }}
        className="mt-8 text-center font-malayalam font-bold text-7xl leading-tight drop-shadow-[0_4px_4px_rgba(0,0,0,0.6)]"
      >
        {result.title}
      </motion.h1>
      <div className="mt-3 flex items-center gap-4 text-3xl text-news-gold font-bold">
        {result.category && <span className="font-malayalam">{result.category}</span>}
        <span className="text-2xl uppercase tracking-widest text-white/70">
          {result.type === 'group' ? 'Group item' : 'Individual item'}
        </span>
      </div>

      <div className="mt-12 grid w-full max-w-6xl gap-5">
        {places.map((p, i) => (
          <motion.div
            key={p.key}
            initial={{ x: -60, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            transition={{ delay: 0.6 + i * 0.25 }}
            className={`flex items-center gap-6 rounded-xl bg-white/8 px-8 ${
              i === 0 ? 'py-6 ring-4' : 'py-4 ring-2'
            } ${p.ring}`}
          >
            <span className={i === 0 ? 'text-7xl' : 'text-5xl'}>{p.medal}</span>
            <span className="w-24 font-display text-3xl font-bold uppercase text-white/70">
              {p.label}
            </span>
            <span
              className={`font-malayalam font-bold truncate ${i === 0 ? 'text-6xl text-news-gold' : 'text-5xl'}`}
            >
              {result[p.key]}
            </span>
          </motion.div>
        ))}
      </div>

      {queued > 0 && (
        <div className="absolute bottom-6 right-8 text-2xl text-white/60 font-bold">
          +{queued} more result{queued === 1 ? '' : 's'}
        </div>
      )}
    </motion.div>
  )
}
