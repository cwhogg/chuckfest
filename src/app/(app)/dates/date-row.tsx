'use client'

import { useOptimistic, useState, useTransition } from 'react'
import type { DateResponse } from '@/db/schema'
import { cn } from '@/components/ui'
import { respondToDate } from './actions'

const CHOICES: { value: DateResponse; label: string; on: string }[] = [
  { value: 'yes', label: 'Yes', on: 'bg-pine text-card border-pine' },
  { value: 'maybe', label: 'Maybe', on: 'bg-gold text-ink border-gold' },
  { value: 'no', label: 'No', on: 'bg-ember text-card border-ember' },
]

export function DateChoice({ optionId, mine, disabled }: { optionId: string; mine: DateResponse | null; disabled?: boolean }) {
  const [optimistic, setOptimistic] = useOptimistic(mine)
  const [, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  // Shown after an answer has been stored, so nobody has to wonder whether a tap counted.
  const [saved, setSaved] = useState(false)

  return (
    <div>
      <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Your availability">
        {CHOICES.map((c) => (
          <button
            key={c.value}
            type="button"
            role="radio"
            aria-checked={optimistic === c.value}
            disabled={disabled}
            onClick={() =>
              start(async () => {
                setError(null)
                setSaved(false)
                setOptimistic(c.value)
                try {
                  const res = await respondToDate(optionId, c.value)
                  if (res.ok) setSaved(true)
                  else setError(res.error)
                } catch {
                  // The request never reached the site (connection dropped, or the page is out of date).
                  setError('Not saved. Reload the page and try again.')
                }
              })
            }
            className={cn(
              'h-10 rounded-lg border text-sm font-semibold transition-colors disabled:opacity-60',
              optimistic === c.value ? c.on : 'border-line bg-card text-ink hover:bg-paper',
            )}
          >
            {c.label}
          </button>
        ))}
      </div>
      <p className="mt-1 min-h-4 text-xs" aria-live="polite">
        {error ? <span className="font-semibold text-ember">{error}</span> : saved ? <span className="font-semibold text-pine">✓ Saved</span> : null}
      </p>
    </div>
  )
}
