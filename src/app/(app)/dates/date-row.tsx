'use client'

import { useOptimistic, useState, useTransition } from 'react'
import type { DateResponse } from '@/db/schema'
import { cn, inputClass } from '@/components/ui'
import { reportProblem } from '@/lib/track'
import { noteOnDate, respondToDate } from './actions'

const CHOICES: { value: DateResponse; label: string; on: string }[] = [
  { value: 'yes', label: 'Yes', on: 'bg-pine text-card border-pine' },
  { value: 'maybe', label: 'Maybe', on: 'bg-gold text-ink border-gold' },
  { value: 'no', label: 'No', on: 'bg-ember text-card border-ember' },
]

const MAX_NOTE = 200

/**
 * One member's answer for one date option: Yes, Maybe or No, saved the moment it is tapped,
 * and an optional note to go with it ("Yes, but I'd arrive a day late") that everyone can read.
 */
export function DateChoice({ optionId, mine, note, disabled }: { optionId: string; mine: DateResponse | null; note?: string | null; disabled?: boolean }) {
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
                  else {
                    setError(res.error)
                    reportProblem(res.error)
                  }
                } catch {
                  // The request never reached the site (connection dropped, or the page is out of date).
                  setError('Not saved. Reload the page and try again.')
                  reportProblem('Date answer not saved: the request did not reach the site')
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
      {/* A note goes with an answer, so it is offered once there is one. */}
      {optimistic && <DateNote optionId={optionId} note={note ?? null} disabled={disabled} />}
    </div>
  )
}

function DateNote({ optionId, note, disabled }: { optionId: string; note: string | null; disabled?: boolean }) {
  // What is stored, as far as this page knows; updated the moment a save comes back.
  const [stored, setStored] = useState(note)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(note ?? '')
  const [error, setError] = useState<string | null>(null)
  const [isPending, start] = useTransition()

  const save = (value: string) =>
    start(async () => {
      setError(null)
      try {
        const res = await noteOnDate(optionId, value)
        if (!res.ok) {
          reportProblem(res.error)
          return setError(res.error)
        }
        setStored(res.data ?? null)
        setText(res.data ?? '')
        setEditing(false)
      } catch {
        setError('Not saved. Reload the page and try again. What you typed is still here.')
        reportProblem('Date note not saved: the request did not reach the site')
      }
    })

  if (!editing) {
    return (
      <p className="text-sm">
        {stored && (
          <>
            <span className="text-muted">Your note:</span> <span className="text-ink">{stored}</span>{' '}
          </>
        )}
        {!disabled && (
          <button type="button" onClick={() => setEditing(true)} className="font-semibold text-lake underline-offset-4 hover:underline">
            {stored ? 'Edit' : 'Add a note'}
          </button>
        )}
      </p>
    )
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        save(text)
      }}
      aria-busy={isPending}
    >
      <label className="block text-sm">
        <span className="mb-1 block font-semibold text-ink">Your note</span>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_NOTE}
          autoFocus
          placeholder="e.g. Yes, but I'd have to arrive Thursday"
          className={inputClass}
        />
        <span className="mt-1 block text-xs text-muted">Everyone can read it next to your answer.</span>
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="submit" disabled={isPending} className="inline-flex h-9 items-center rounded-lg bg-pine px-3 text-sm font-semibold text-card disabled:opacity-50">
          {isPending ? 'Saving…' : 'Save note'}
        </button>
        <button
          type="button"
          disabled={isPending}
          onClick={() => {
            setText(stored ?? '')
            setError(null)
            setEditing(false)
          }}
          className="text-sm font-semibold text-lake"
        >
          Cancel
        </button>
        {stored && (
          <button type="button" disabled={isPending} onClick={() => save('')} className="text-sm font-semibold text-ember">
            Remove note
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-sm text-ember">
          {error}
        </p>
      )}
    </form>
  )
}
