import Link from 'next/link'
import { rangeLabel, shortDate } from '@/lib/dates'
import type { getDatePrompt } from '@/server/dashboard'
import { DateChoice } from './dates/date-row'

type Prompt = NonNullable<Awaited<ReturnType<typeof getDatePrompt>>>

/**
 * The date poll, front and center on Home. Shown only while this member still has dates
 * to pick: it is the one thing we want from them, so they can answer right here.
 */
export function DatePrompt({ prompt, year }: { prompt: Prompt; year: number }) {
  const left = prompt.total - prompt.answered
  return (
    <section aria-labelledby="date-prompt-heading" className="rounded-2xl border-2 border-gold bg-gold-soft/60 p-4 sm:p-6">
      <p className="text-sm font-semibold text-bark">{prompt.answered === 0 ? 'First thing to do' : 'Almost there'}</p>
      <h2 id="date-prompt-heading" className="mt-0.5 font-display text-3xl font-bold leading-tight text-bark sm:text-4xl">
        Which dates work for you?
      </h2>
      <p className="mt-2 max-w-prose text-[17px] text-ink">
        Tap Yes, Maybe or No for each of the {prompt.total} options for Chuckfest {year}
        {prompt.deadline ? (
          <>
            , by <strong>{shortDate(prompt.deadline)}</strong>
          </>
        ) : null}
        . Each answer saves as you tap it.
      </p>

      <div className="mt-4" aria-live="polite">
        <div className="flex items-baseline justify-between text-sm font-semibold text-bark">
          <span>
            {prompt.answered} of {prompt.total} answered
          </span>
          <span>{left === 1 ? '1 to go' : `${left} to go`}</span>
        </div>
        <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-card" role="presentation">
          <div className="h-full rounded-full bg-pine transition-[width]" style={{ width: `${(prompt.answered / prompt.total) * 100}%` }} />
        </div>
      </div>

      <ul className="mt-4 space-y-2">
        {prompt.options.map((o) => (
          <li key={o.id} className={`rounded-xl border bg-card p-3 sm:p-4 ${o.mine ? 'border-line' : 'border-bark/40 shadow-[0_1px_0_rgba(20,35,27,0.08)]'}`}>
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="text-[17px] font-semibold text-ink">
                {shortDate(o.startDate)} – {shortDate(o.endDate)}
              </p>
              <p className="text-xs text-muted">
                {o.yes + o.maybe > 0 ? (
                  <>
                    <span className="font-semibold text-pine">{o.yes} yes</span> · {o.maybe} maybe so far
                  </>
                ) : (
                  'No answers yet'
                )}
              </p>
            </div>
            {o.notes.length > 0 && (
              <p className="mb-2 rounded-md bg-gold-soft px-2.5 py-1.5 text-sm text-bark">
                Heads up, not a blocker: {o.notes.map((b) => `${rangeLabel(b)}${b.note ? ` (${b.note})` : ''}`).join('; ')}
              </p>
            )}
            <DateChoice optionId={o.id} mine={o.mine} />
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-ink">
        Want to see who can make each one?{' '}
        <Link href="/dates" className="font-semibold text-lake">
          Open the full date poll
        </Link>
      </p>
    </section>
  )
}
