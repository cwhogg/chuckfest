'use client'

import { useState } from 'react'
import { ActionButton } from '@/components/action-button'
import { cn, inputClass } from '@/components/ui'
import { EmailPreview } from '@/components/email-preview'
import { announceTentativeDates, showTentativeDatesEmail } from './actions'

/**
 * Choose the tentative window, then email everyone. Nothing is chosen for you unless a window
 * was announced before, so the email can never go out naming dates nobody picked.
 */
export function TentativeDatesSender({
  options,
  announced,
  people,
}: {
  /** Each window in the poll: `label` goes in the list, `dates` is what the email will call it. */
  options: { id: string; label: string; dates: string }[]
  announced: string | null
  people: number
}) {
  const [chosen, setChosen] = useState(announced ?? '')
  const option = options.find((o) => o.id === chosen)
  return (
    <div className="flex flex-wrap items-start gap-2 sm:justify-end">
      <select value={chosen} onChange={(e) => setChosen(e.target.value)} className={cn(inputClass, 'h-9 w-auto max-w-full text-sm')} aria-label="Tentative dates">
        <option value="">Choose the dates…</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      <EmailPreview load={() => showTentativeDatesEmail(chosen)} disabled={!option} />
      <ActionButton
        // A new button for each choice, so a half-confirmed send for other dates cannot linger.
        key={chosen}
        action={() => announceTentativeDates(chosen)}
        requireCurrent
        size="sm"
        disabled={!option}
        confirm={option ? `Email all ${people} members "Tentative dates are ${option.dates}. Last chance to vote!"?` : undefined}
      >
        Email everyone
      </ActionButton>
    </div>
  )
}
