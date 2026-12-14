'use client'

import React from 'react'

import type { PivotPage } from '@/live/sequence'

interface PivotTableSlideProps {
  data: PivotPage
  participantLabel?: string
}

/**
 * One page of a category's results grid, sized for a 27"+ monitor: a handful of items as
 * columns with horizontal titles, one row per participant filling the height, big numbers.
 * A green cell is a first place; the Total column is the whole category, not just this page.
 */
export const PivotTableSlide: React.FC<PivotTableSlideProps> = ({
  data,
  participantLabel = 'മദ്രസ',
}) => {
  const cols = `minmax(14rem, 1.4fr) repeat(${data.headers.length}, minmax(0, 1fr)) 8rem`

  return (
    <div className="grow flex flex-col bg-white p-6 gap-4 overflow-hidden">
      <div className="flex items-center gap-4 shrink-0">
        <div className="bg-news-black text-white text-2xl font-display font-bold px-5 py-1.5 skew-x-[-10deg]">
          <div className="skew-x-[10deg] tracking-widest">RESULTS</div>
        </div>
        <h2 className="text-5xl font-malayalam font-bold text-news-red truncate">{data.title}</h2>
        {data.pageCount > 1 && (
          <div
            className="ml-auto flex items-center gap-2"
            aria-label={`Page ${data.page} of ${data.pageCount}`}
          >
            {Array.from({ length: data.pageCount }, (_, i) => (
              <span
                key={i}
                className={`h-3 rounded-full transition-all ${
                  i + 1 === data.page ? 'w-10 bg-news-red' : 'w-3 bg-slate-300'
                }`}
              />
            ))}
          </div>
        )}
      </div>

      <div
        className="grow grid rounded-md overflow-hidden border border-slate-200 shadow-sm"
        style={{
          gridTemplateColumns: cols,
          gridTemplateRows: `auto repeat(${data.rows.length}, minmax(0, 1fr))`,
        }}
      >
        <div className="bg-news-dark text-white font-malayalam font-bold text-2xl px-4 py-3 flex items-end">
          {participantLabel}
        </div>
        {data.headers.map((h, i) => (
          <div
            key={i}
            className="bg-news-dark text-white font-anek-malayalam font-bold text-xl leading-tight px-2 py-3 flex items-end justify-center text-center border-l border-white/15"
          >
            <span className="line-clamp-3">{h}</span>
          </div>
        ))}
        <div className="bg-news-red text-white font-display font-bold text-2xl uppercase tracking-wider flex items-end justify-center py-3">
          Total
        </div>

        {data.rows.map((row, r) => {
          const zebra = r % 2 === 0 ? 'bg-white' : 'bg-slate-50'
          return (
            <React.Fragment key={row.category}>
              <div
                className={`${zebra} px-4 flex items-center font-malayalam font-bold text-3xl text-news-black border-t border-slate-200 min-w-0`}
              >
                <span className="truncate">{row.category}</span>
              </div>
              {row.values.map((v, i) => (
                <div
                  key={i}
                  className={`flex items-center justify-center font-mono text-4xl font-bold border-t border-l border-slate-200 ${
                    row.firsts?.[i] ? 'bg-green-600 text-white' : `${zebra} text-slate-800`
                  }`}
                >
                  {v > 0 ? v : <span className="text-slate-300 text-2xl">·</span>}
                </div>
              ))}
              <div className="flex items-center justify-center font-mono text-5xl font-bold text-news-red bg-news-red/10 border-t border-l border-slate-300">
                {row.total}
              </div>
            </React.Fragment>
          )
        })}
      </div>
    </div>
  )
}
