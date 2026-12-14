'use client'

import React from 'react'
import { motion } from 'framer-motion'
import { PivotTableData } from '../../app/(frontend)/types'
import { ChevronRight } from 'lucide-react'

interface MobilePivotTableProps {
  data: PivotTableData
  index: number
  participantLabel?: string
}

export const MobilePivotTable: React.FC<MobilePivotTableProps> = ({
  data,
  index,
  participantLabel = 'മദ്രസ',
}) => {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.1 }}
      className="w-full px-4 py-6"
    >
      <div className="mb-4">
        <div className="flex items-center gap-2 mb-2">
          <div className="bg-foreground text-background px-3 py-1 text-xs font-display font-bold uppercase">
            Category
          </div>
          <ChevronRight className="w-4 h-4 text-primary" />
        </div>
        <h3 className="text-2xl font-malayalam font-bold text-primary">{data.title}</h3>
        <div className="h-1 w-16 bg-accent mt-2"></div>
      </div>

      <div className="bg-background rounded-lg shadow-lg overflow-hidden border border-border">
        {/* Table Header - Scrollable */}
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-primary-deep dark:bg-primary text-primary-foreground">
              <tr>
                <th className="sticky left-0 z-10 bg-primary-deep dark:bg-primary px-3 py-3 text-left font-malayalam font-bold text-sm border-r border-primary-foreground/20 shadow-[2px_0_5px_rgba(0,0,0,0.2)]">
                  {participantLabel}
                </th>
                {data.headers.map((header, idx) => (
                  <th
                    key={idx}
                    className="px-2 py-3 text-xs font-anek-malayalam font-bold border-r border-primary-foreground/20 min-w-[60px]"
                  >
                    <div
                      className="rotate-180 [writing-mode:vertical-rl] ml-auto mr-auto flex items-center justify-center break-words"
                      style={{
                        height: `${Math.max(150, header.length * 8)}px`,
                      }}
                    >
                      {header}
                    </div>
                  </th>
                ))}
                <th className="px-3 py-3 text-sm font-display font-bold bg-primary min-w-[80px]">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row, rowIdx) => (
                <tr key={rowIdx} className={rowIdx % 2 === 0 ? 'bg-background' : 'bg-muted'}>
                  <td className="sticky left-0 z-10 px-3 py-2 font-malayalam font-bold text-sm text-foreground border-r border-border shadow-[2px_0_5px_rgba(0,0,0,0.05)] bg-inherit">
                    {row.category}
                  </td>
                  {row.values.map((value, valIdx) => (
                    <td
                      key={valIdx}
                      className={`px-2 py-2 text-center font-mono border-r border-border ${
                        row.firsts?.[valIdx]
                          ? 'bg-success text-success-foreground font-bold text-base'
                          : 'text-foreground text-sm'
                      }`}
                    >
                      {value > 0 ? value : <span className="text-muted-foreground/50 text-xs">-</span>}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-center font-mono font-bold text-base text-primary bg-primary/10 border-l border-border">
                    {row.total}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="bg-muted px-4 py-2 text-xs text-muted-foreground border-t border-border flex items-center gap-2">
          <ChevronRight className="w-3 h-3" />
          <span>Swipe to see all items</span>
        </div>
      </div>
    </motion.div>
  )
}
