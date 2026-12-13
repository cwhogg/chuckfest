'use client'

import { useEffect, useId, useOptimistic, useRef, useState, useTransition } from 'react'
import { Check, Plus, ThumbsDown } from 'lucide-react'
import { cn } from '@/components/ui'
import { reportProblem } from '@/lib/track'
import { toggleVote, voteAgainst } from './actions'

const NOTE_MAX = 200

type Votes = { voted: boolean; count: number; against: string | null; againstCount: number }

/**
 * A member's two ways to weigh in on a site: vote for it, or vote against it with a reason.
 * They are one or the other, never both: choosing one takes back the other. Each press is
 * saved at once and shown straight away; if saving fails the buttons go back and say so.
 */
export function VoteButton({
  siteId,
  siteName,
  voted,
  count,
  against,
  againstCount,
  canVoteMore,
  locked,
  size = 'md',
}: {
  siteId: string
  siteName: string
  voted: boolean
  count: number
  /** This member's reason for voting against the site, or null when they have not. */
  against: string | null
  againstCount: number
  canVoteMore: boolean
  locked?: boolean
  size?: 'md' | 'lg'
}) {
  const [state, setState] = useOptimistic<Votes>({ voted, count, against, againstCount })
  const [, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState(against ?? '')
  const input = useRef<HTMLInputElement>(null)
  const noteId = useId()
  const isAgainst = state.against !== null

  useEffect(() => {
    if (open) input.current?.focus()
  }, [open])

  const save = (next: Votes, send: () => ReturnType<typeof toggleVote>, what: string) =>
    start(async () => {
      setError(null)
      setState(next)
      try {
        const res = await send()
        if (!res.ok) {
          setError(res.error)
          reportProblem(res.error)
        }
      } catch {
        setError('Not saved. Reload the page and try again.')
        reportProblem(`${what} not saved: the request did not reach the site`)
      }
    })

  const pressVote = () => {
    const on = !state.voted
    save(
      // Voting for a site takes back this member's vote against it.
      { voted: on, count: state.count + (on ? 1 : -1), against: on ? null : state.against, againstCount: state.againstCount - (on && isAgainst ? 1 : 0) },
      () => toggleVote(siteId, on),
      'Site vote',
    )
    if (on) setOpen(false)
  }

  const saveAgainst = () => {
    const reason = note.replace(/\s+/g, ' ').trim()
    if (!reason) {
      setError('Say why, so the group knows.')
      input.current?.focus()
      return
    }
    setOpen(false)
    save(
      { voted: false, count: state.count - (state.voted ? 1 : 0), against: reason, againstCount: state.againstCount + (isAgainst ? 0 : 1) },
      () => voteAgainst(siteId, reason),
      'Vote against a site',
    )
  }

  const removeAgainst = () => {
    setOpen(false)
    setNote('')
    save({ ...state, against: null, againstCount: state.againstCount - 1 }, () => voteAgainst(siteId, null), 'Taking back a vote against a site')
  }

  const height = size === 'lg' ? 'h-11 px-4 text-[15px]' : 'h-9 px-3 text-sm'
  const pill = 'ml-0.5 rounded-full px-1.5 text-xs'

  return (
    // On a phone the buttons sit on their own line and the reason box opens in the page; from
    // tablet width up they sit to the right and the box floats under them.
    <div className="flex w-full flex-col items-start gap-1 sm:relative sm:w-auto sm:shrink-0 sm:items-end">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={locked || (!state.voted && !canVoteMore)}
          aria-pressed={state.voted}
          onClick={pressVote}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg border font-semibold transition-colors disabled:opacity-50',
            height,
            state.voted ? 'border-pine bg-pine text-card' : 'border-line bg-card text-ink hover:bg-pine-soft',
          )}
        >
          {state.voted ? <Check size={16} /> : <Plus size={16} />}
          {state.voted ? 'Voted' : 'Vote'}
          <span className={cn(pill, state.voted ? 'bg-card/20' : 'bg-paper')}>{state.count}</span>
        </button>
        <button
          type="button"
          disabled={locked}
          aria-pressed={isAgainst}
          aria-expanded={open}
          aria-label={isAgainst ? `You voted against ${siteName}. Change or take it back` : `Vote against ${siteName}`}
          title={isAgainst ? 'You voted against this site' : 'Vote against this site'}
          onClick={() => {
            setError(null)
            setNote(state.against ?? note)
            setOpen((o) => !o)
          }}
          className={cn(
            'inline-flex items-center gap-1 rounded-lg border font-semibold transition-colors disabled:opacity-50',
            size === 'lg' ? 'h-11 px-3 text-[15px]' : 'h-9 px-2.5 text-sm',
            isAgainst ? 'border-ember bg-ember text-card' : 'border-line bg-card text-muted hover:bg-ember-soft hover:text-ember',
          )}
        >
          <ThumbsDown size={16} />
          {size === 'lg' && (isAgainst ? 'Against' : 'Vote against')}
          {(state.againstCount > 0 || size === 'lg') && <span className={cn(pill, isAgainst ? 'bg-card/20' : 'bg-paper')}>{state.againstCount}</span>}
        </button>
      </div>

      {open && (
        <form
          className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-left shadow-lg sm:absolute sm:right-0 sm:top-full sm:z-20 sm:w-72"
          onSubmit={(e) => {
            e.preventDefault()
            saveAgainst()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false)
          }}
        >
          <label htmlFor={noteId} className="block text-sm font-semibold text-ink">
            Why not {siteName}?
          </label>
          <p className="text-xs text-muted">Everyone sees your reason next to the site.{state.voted ? ' This replaces your vote for it.' : ''}</p>
          <input
            ref={input}
            id={noteId}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={NOTE_MAX}
            placeholder="Too far, did it already, bugs in July…"
            className="mt-2 h-10 w-full rounded-lg border border-line bg-paper px-3 text-[15px] text-ink outline-none focus:border-pine"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="submit" className="h-9 rounded-lg bg-ember px-3 text-sm font-semibold text-card">
              {isAgainst ? 'Save reason' : 'Vote against'}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="h-9 rounded-lg border border-line bg-card px-3 text-sm font-semibold text-ink">
              Cancel
            </button>
            {isAgainst && (
              <button type="button" onClick={removeAgainst} className="h-9 px-1 text-sm font-semibold text-lake">
                Take it back
              </button>
            )}
          </div>
        </form>
      )}
      {error && <p className="text-xs text-ember sm:max-w-56 sm:text-right">{error}</p>}
    </div>
  )
}
