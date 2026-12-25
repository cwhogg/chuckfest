'use client'

import { useState } from 'react'
import { ActionButton } from '@/components/action-button'
import { cn, inputClass } from '@/components/ui'
import { askIfNoIsFinal } from './actions'

type No = { key: string; memberId: string; name: string; short: string; dates: string; week: string }

/**
 * Choose whose No to ask about, and optionally whose other No to mention, then email that one
 * person. Nothing is chosen for you, and the confirm step says who gets it and what it mentions.
 */
export function FirmNoAsker({ nos }: { nos: No[] }) {
  const [ask, setAsk] = useState('')
  const [also, setAlso] = useState('')
  const asked = nos.find((n) => n.key === ask)
  // The person being asked cannot also be the one mentioned.
  const others = nos.filter((n) => n.memberId !== asked?.memberId)
  const mentioned = others.find((n) => n.key === also)
  const select = cn(inputClass, 'h-9 w-auto max-w-full text-sm')
  return (
    <div className="flex max-w-full flex-col items-start gap-2 sm:items-end">
      <select
        value={ask}
        onChange={(e) => {
          setAsk(e.target.value)
          setAlso('')
        }}
        className={select}
        aria-label="Who to ask, and about which dates"
      >
        <option value="">Choose who to ask…</option>
        {nos.map((n) => (
          <option key={n.key} value={n.key}>
            {n.name}: No to {n.dates}
          </option>
        ))}
      </select>
      <select value={mentioned ? also : ''} onChange={(e) => setAlso(e.target.value)} className={select} disabled={!asked} aria-label="Also say who else is being asked">
        <option value="">Don&apos;t mention anyone else</option>
        {others.map((n) => (
          <option key={n.key} value={n.key}>
            Say we&apos;re also asking {n.name} about {n.dates}
          </option>
        ))}
      </select>
      <ActionButton
        // A new button for each choice, so a half-confirmed send for someone else cannot linger.
        key={`${ask}|${also}`}
        action={() => askIfNoIsFinal(ask, mentioned ? also : null)}
        requireCurrent
        size="sm"
        disabled={!asked}
        confirm={
          asked
            ? `Email ${asked.name} "Is ${asked.week} absolutely a no for you?"${mentioned ? `, saying we're also asking ${mentioned.short} about ${mentioned.week}` : ''}?`
            : undefined
        }
      >
        {asked ? `Email ${asked.short}` : 'Email them'}
      </ActionButton>
    </div>
  )
}
