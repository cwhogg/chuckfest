'use client'

import { useOptimistic, useState, useTransition } from 'react'
import type { Attendance } from '@/db/schema'
import { cn } from '@/components/ui'
import { reportProblem } from '@/lib/track'
import { setMyAttendance } from './actions'

const OPTIONS: { value: Attendance; label: string; short: string; on: string }[] = [
  { value: 'in', label: "I'm in", short: 'Yes', on: 'bg-pine text-card border-pine' },
  { value: 'maybe', label: 'Maybe', short: 'Maybe', on: 'bg-gold text-ink border-gold' },
  { value: 'out', label: "I'm out", short: 'No', on: 'bg-ember text-card border-ember' },
]

/**
 * "Are you going?", saved the moment an answer is tapped. On the Trip page it is three large
 * buttons under its own heading. With `compact` it is one line, question and buttons together,
 * for the top of Home where it must not push the date question down the page.
 */
export function AttendancePicker({ current, compact = false }: { current: Attendance | null; compact?: boolean }) {
  const [value, setValue] = useOptimistic(current)
  const [, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const buttons = OPTIONS.map((o) => (
    <button
      key={o.value}
      type="button"
      role="radio"
      aria-checked={value === o.value}
      onClick={() =>
        start(async () => {
          setError(null)
          setValue(o.value)
          try {
            const res = await setMyAttendance(o.value)
            if (!res.ok) {
              setError(res.error)
              reportProblem(res.error)
            }
          } catch {
            setError('Not saved. Reload the page and try again.')
            reportProblem('"Are you going?" not saved: the request did not reach the site')
          }
        })
      }
      className={cn(
        'border font-semibold transition-colors',
        compact ? 'h-9 min-w-[3.25rem] rounded-lg px-3.5 text-sm' : 'h-12 rounded-xl text-[15px]',
        value === o.value ? o.on : 'border-line bg-card text-ink hover:bg-paper',
      )}
    >
      {compact ? o.short : o.label}
    </button>
  ))

  if (compact) {
    return (
      <div id="going-question" className="w-full scroll-mt-20 sm:w-auto">
        <div className="flex items-center justify-between gap-3">
          <p id="going-question-label" className="text-[15px] font-semibold text-ink">
            Are you going?
          </p>
          <div className="flex gap-1.5" role="radiogroup" aria-labelledby="going-question-label">
            {buttons}
          </div>
        </div>
        {error && <p className="mt-1 text-right text-sm text-ember">{error}</p>}
      </div>
    )
  }

  return (
    <div>
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Are you going?">
        {buttons}
      </div>
      {error && <p className="mt-1 text-sm text-ember">{error}</p>}
    </div>
  )
}
