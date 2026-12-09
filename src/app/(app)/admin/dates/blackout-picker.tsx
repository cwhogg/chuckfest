'use client'

import { useEffect, useRef, useState, useTransition, type FormEvent, type KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { ActionResult } from '@/server/result'
import { Button, Field, cn, inputClass } from '@/components/ui'
import { WEEKDAY_LETTERS, WEEKDAY_NAMES, longDate, monthOf, monthTitle, monthWeeks, pickDay, shiftDay, shiftMonth } from '@/lib/calendar'
import { daysInRange } from '@/lib/blackouts'
import { rangeLabel } from '@/lib/dates'

type Blackout = { startDate: string; endDate: string; note: string | null; blocking: boolean }

const ARROWS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }

/**
 * Pick blackout dates on a calendar: click the first day, then the last, and give a reason.
 * The start and stop boxes show the same selection and can be typed into instead.
 */
export function BlackoutPicker({
  action,
  blackouts,
  firstMonth,
}: {
  action: (formData: FormData) => Promise<ActionResult<unknown>>
  blackouts: Blackout[]
  /** The month the calendar opens on, YYYY-MM. */
  firstMonth: string
}) {
  const [month, setMonth] = useState(firstMonth)
  const [sel, setSel] = useState({ start: '', end: '' })
  const [hover, setHover] = useState('')
  const [reason, setReason] = useState('')
  const [blocking, setBlocking] = useState(true)
  const [yearly, setYearly] = useState(false)
  const [result, setResult] = useState<ActionResult<unknown> | null>(null)
  const [isPending, startTransition] = useTransition()
  const root = useRef<HTMLDivElement>(null)
  const focusNext = useRef('')

  // While only the start is chosen, the day under the pointer previews where the range would end.
  const previewEnd = sel.start && !sel.end && hover ? hover : sel.end
  const [lo, hi] = !sel.start ? ['', ''] : !previewEnd ? [sel.start, sel.start] : previewEnd < sel.start ? [previewEnd, sel.start] : [sel.start, previewEnd]
  // A day that is ruled out wins over one that is only noted.
  const blackoutOn = (day: string) => {
    const on = blackouts.filter((b) => b.startDate <= day && day <= b.endDate)
    return on.find((b) => b.blocking) ?? on[0]
  }
  const describe = (b: Blackout) => `${b.blocking ? 'Blacked out' : 'Noted, not a blocker'}${b.note ? `: ${b.note}` : ''}`

  function focusDay(day: string): boolean {
    const el = [...(root.current?.querySelectorAll<HTMLButtonElement>(`button[data-day="${day}"]`) ?? [])].find((b) => b.offsetParent !== null)
    el?.focus()
    return Boolean(el)
  }

  // After an arrow key moves past the months on screen, focus the day once its month has rendered.
  useEffect(() => {
    if (focusNext.current && focusDay(focusNext.current)) focusNext.current = ''
  }, [month])

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const from = (e.target as HTMLElement).dataset?.day
    const by = ARROWS[e.key]
    if (!from || !by) return
    e.preventDefault()
    const to = shiftDay(from, by)
    if (!focusDay(to)) {
      focusNext.current = to
      setMonth(monthOf(to))
    }
  }

  function setDate(which: 'start' | 'end', value: string) {
    setResult(null)
    setSel((s) => ({ ...s, [which]: value }))
    if (value) setMonth(monthOf(value))
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const data = new FormData()
    data.set('startDate', sel.start)
    data.set('endDate', sel.end || sel.start)
    data.set('note', reason)
    data.set('blocking', blocking ? 'yes' : 'no')
    data.set('yearly', yearly ? 'yes' : 'no')
    startTransition(async () => {
      const r = await action(data)
      setResult(r)
      if (r.ok) {
        setSel({ start: '', end: '' })
        setReason('')
        setBlocking(true)
        setYearly(false)
      }
    })
  }

  // One day in the grid can be reached with Tab; arrow keys move between the rest.
  const tabStop = sel.start && [month, shiftMonth(month, 1)].includes(monthOf(sel.start)) ? sel.start : `${month}-01`
  const summary = sel.start
    ? `${rangeLabel({ startDate: lo, endDate: hi })}, ${lo.slice(0, 4)} · ${daysInRange(lo, hi)} ${daysInRange(lo, hi) === 1 ? 'day' : 'days'}`
    : 'Click the first day, then the last day. For one day, click it and add it.'

  return (
    <form onSubmit={submit} className="mt-3" aria-busy={isPending}>
      <div ref={root} onKeyDown={onKeyDown} onMouseLeave={() => setHover('')} className="rounded-lg border border-line p-3">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setMonth(shiftMonth(month, -1))}
            aria-label="Earlier months"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink hover:bg-paper"
          >
            <ChevronLeft size={20} />
          </button>
          <button
            type="button"
            onClick={() => setMonth(shiftMonth(month, 1))}
            aria-label="Later months"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink hover:bg-paper"
          >
            <ChevronRight size={20} />
          </button>
        </div>
        <div className="-mt-10 grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {[month, shiftMonth(month, 1)].map((m, i) => (
            <div key={m} className={cn(i === 1 && 'hidden sm:block')}>
              <p className="flex h-10 items-center justify-center font-semibold" aria-live={i === 0 ? 'polite' : undefined}>
                {monthTitle(m)}
              </p>
              <div role="grid" aria-label={monthTitle(m)} className="mt-1">
                <div role="row" className="grid grid-cols-7">
                  {WEEKDAY_LETTERS.map((d, n) => (
                    <span key={n} role="columnheader" aria-label={WEEKDAY_NAMES[n]} className="pb-1 text-center text-xs font-semibold text-muted">
                      {d}
                    </span>
                  ))}
                </div>
                {monthWeeks(m).map((week, w) => (
                  <div key={w} role="row" className="grid grid-cols-7">
                    {week.map((day, n) => {
                      if (!day) return <span key={n} role="gridcell" />
                      const taken = blackoutOn(day)
                      const picked = Boolean(lo) && lo <= day && day <= hi
                      const edge = picked && (day === lo || day === hi)
                      return (
                        <span key={n} role="gridcell" className={cn('py-px', picked && !edge && 'bg-pine-soft', picked && day === lo && lo !== hi && 'rounded-l-lg bg-pine-soft', picked && day === hi && lo !== hi && 'rounded-r-lg bg-pine-soft')}>
                          <button
                            type="button"
                            data-day={day}
                            tabIndex={day === tabStop ? 0 : -1}
                            aria-pressed={picked}
                            aria-label={`${longDate(day)}${taken ? `, ${describe(taken)}` : ''}`}
                            title={taken ? describe(taken) : undefined}
                            onClick={() => {
                              setResult(null)
                              setSel((s) => pickDay(s, day))
                            }}
                            onMouseEnter={() => setHover(day)}
                            onFocus={() => setHover(day)}
                            className={cn(
                              'flex h-10 w-full items-center justify-center rounded-lg text-sm tabular-nums transition-colors',
                              edge
                                ? 'bg-pine font-semibold text-card'
                                : picked
                                  ? 'font-semibold text-pine'
                                  : taken?.blocking
                                    ? 'bg-ember-soft font-semibold text-ember hover:bg-ember-soft/70'
                                    : taken
                                      ? 'bg-gold-soft font-semibold text-bark hover:bg-gold-soft/70'
                                      : 'text-ink hover:bg-paper',
                            )}
                          >
                            {Number(day.slice(8))}
                          </button>
                        </span>
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm bg-pine" aria-hidden /> New blackout
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm bg-ember-soft ring-1 ring-ember/30" aria-hidden /> Already blacked out
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm bg-gold-soft ring-1 ring-gold/50" aria-hidden /> Noted, not a blocker
          </span>
        </p>
      </div>

      <p className={cn('mt-3 text-sm', sel.start ? 'font-semibold text-ink' : 'text-muted')} aria-live="polite">
        {summary}
      </p>

      <fieldset disabled={isPending} className="mt-2 space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start date">
            <input type="date" required value={sel.start} max={sel.end || undefined} onChange={(e) => setDate('start', e.target.value)} className={inputClass} />
          </Field>
          <Field label="Stop date" hint="Leave empty for one day.">
            <input type="date" value={sel.end} min={sel.start || undefined} onChange={(e) => setDate('end', e.target.value)} className={inputClass} />
          </Field>
        </div>
        <Field label="Reason" hint="Members see this on the Dates page.">
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={120} placeholder="e.g. Ian's wedding" className={inputClass} />
        </Field>
        <label className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" checked={!blocking} onChange={(e) => setBlocking(!e.target.checked)} className="mt-0.5 h-5 w-5 accent-pine" />
          <span>
            <span className="font-semibold text-ink">Not a blocker</span>
            <span className="block text-muted">Keep trip windows on these dates, and show the reason to voters as a note.</span>
          </span>
        </label>
        <label className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" checked={yearly} onChange={(e) => setYearly(e.target.checked)} className="mt-0.5 h-5 w-5 accent-pine" />
          <span>
            <span className="font-semibold text-ink">Repeats every year</span>
            <span className="block text-muted">For a birthday or anniversary. It applies to every future trip without being added again.</span>
          </span>
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={!sel.start}>
            {isPending ? 'Adding…' : blocking ? 'Add blackout' : 'Add note'}
          </Button>
          {sel.start && (
            <Button
              type="button"
              size="sm"
              variant="quiet"
              onClick={() => {
                setSel({ start: '', end: '' })
                setReason('')
                setBlocking(true)
                setYearly(false)
                setResult(null)
              }}
            >
              Clear
            </Button>
          )}
        </div>
      </fieldset>

      {result && !result.ok && (
        <p role="alert" className="mt-2 text-sm text-ember">
          {result.error}
        </p>
      )}
      {result?.ok && typeof result.data === 'string' && (
        <p role="status" className="mt-2 text-sm text-pine">
          {result.data}
        </p>
      )}
    </form>
  )
}
