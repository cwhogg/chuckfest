import { blackoutsFor, getActiveTrip, getDatePoll, getWorldCupFinal, listBlackouts } from '@/server/trips'
import { requireAdmin } from '@/server/session'
import { Badge, Button, Card, Empty, Field, inputClass } from '@/components/ui'
import { ActionButton } from '@/components/action-button'
import { ActionForm } from '@/components/action-form'
import { overlaps, rangeLabel, weekday } from '@/lib/dates'
import { daysInRange, inYear } from '@/lib/blackouts'
import { isWorldCupYear } from '@/lib/world-cup'
import { addBlackout, addDateOptionByHand, deleteBlackout, importBlackouts, makeDateOptions, removeDateOptionByHand, repeatBlackout, saveWorldCupFinal } from '../actions'
import { BlackoutPicker } from './blackout-picker'

export const metadata = { title: 'Admin · Dates' }

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export default async function AdminDatesPage() {
  const admin = await requireAdmin()
  const trip = await getActiveTrip()
  if (!trip) return <Empty>Start a trip first.</Empty>
  const [blackouts, thisYear, worldCupFinal, poll] = await Promise.all([listBlackouts(), blackoutsFor(trip.year), getWorldCupFinal(trip.year), getDatePoll(trip.id, admin.id)])
  // The calendar shows yearly dates in the years either side too, so paging past December still shows them.
  const yearly = blackouts.filter((b) => b.yearly)
  const onCalendar = [...thisYear, ...inYear(yearly, trip.year - 1), ...inYear(yearly, trip.year + 1)]
  const answered = poll.memberCount - poll.missing.length
  // Members who have answered nothing are named once, above the list, not again under every date.
  const silent = new Set(poll.missing.map((m) => m.name))

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <h2 className="text-lg font-semibold">1. Blackout dates</h2>
        <p className="text-sm text-muted">
          Dates the group avoids. Any window that touches one is left out of the poll, unless it is marked &quot;not a blocker&quot;. A date marked
          &quot;every year&quot; (a birthday) carries over to each new trip.
        </p>
        <BlackoutPicker action={addBlackout} blackouts={onCalendar.map((b) => ({ startDate: b.startDate, endDate: b.endDate, note: b.note, blocking: b.blocking }))} firstMonth={`${trip.year}-06`} />
        {blackouts.length > 0 && (
          <ul className="mt-4 divide-y divide-line rounded-lg border border-line">
            {blackouts.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
                <span>
                  {rangeLabel(b)}, {b.yearly ? 'every year' : b.startDate.slice(0, 4)}
                  {b.note && <span className="text-muted"> · {b.note}</span>}
                  {!b.blocking && (
                    <Badge tone="gold" className="ml-2">
                      Not a blocker
                    </Badge>
                  )}
                </span>
                <span className="flex shrink-0 items-center">
                  <ActionButton action={repeatBlackout.bind(null, b.id, !b.yearly)} variant="quiet" size="sm">
                    {b.yearly ? `${b.startDate.slice(0, 4)} only` : 'Every year'}
                  </ActionButton>
                  <ActionButton action={deleteBlackout.bind(null, b.id)} variant="quiet" size="sm">
                    Remove
                  </ActionButton>
                </span>
              </li>
            ))}
          </ul>
        )}
        {isWorldCupYear(trip.year) && (
          <div className="mt-4 rounded-lg border border-gold bg-gold-soft/50 p-3">
            <h3 className="text-base font-semibold">World Cup final weekend</h3>
            <p className="text-sm text-muted">
              {trip.year} is a World Cup year. {worldCupFinal ? `The final weekend is set to ${rangeLabel(worldCupFinal)} and counts as a date to avoid.` : 'Set the weekend of the final so windows that touch it are left out. Until then, voters see a general warning.'}
            </p>
            <ActionForm action={saveWorldCupFinal} className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <Field label="Saturday">
                <input type="date" name="startDate" defaultValue={worldCupFinal?.startDate ?? ''} min={`${trip.year}-06-01`} max={`${trip.year}-08-31`} className={inputClass} />
              </Field>
              <Field label="Sunday">
                <input type="date" name="endDate" defaultValue={worldCupFinal?.endDate ?? ''} min={`${trip.year}-06-01`} max={`${trip.year}-08-31`} className={inputClass} />
              </Field>
              <Button type="submit" size="sm" variant="secondary" className="col-span-2 h-11 sm:col-span-1">
                Save
              </Button>
            </ActionForm>
          </div>
        )}
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer font-semibold text-lake">Type or paste several at once</summary>
          <ActionForm action={importBlackouts} className="mt-3 space-y-3" resetOnSuccess>
            <Field label="Type or paste dates" hint={`One per line, then the reason: July 10-20 Mom's birthday. With no year, ${trip.year} is used.`}>
              <textarea name="text" rows={4} className={`${inputClass} h-auto py-2 font-mono text-sm`} />
            </Field>
            <Field label="Or upload a file" hint="CSV or text, same format.">
              <input type="file" name="file" accept=".csv,.txt,text/csv,text/plain" className="block text-sm" />
            </Field>
            <Button type="submit" size="sm" variant="secondary">
              Add from list
            </Button>
          </ActionForm>
        </details>
      </Card>

      <Card>
        <h2 className="text-lg font-semibold">2. Date options</h2>
        <p className="text-sm text-muted">
          {poll.options.length
            ? `${poll.options.length} options are in the poll; ${answered} of ${poll.memberCount} members have answered at least one.`
            : 'No options yet. Generate a set, or add them one at a time.'}
        </p>
        {poll.options.length > 0 && poll.missing.length > 0 && (
          <p className="mt-1 text-sm text-muted">
            <span className="font-semibold text-ink">No answers at all yet:</span> {poll.missing.map((m) => m.name).join(', ')}.
          </p>
        )}
        {poll.options.length > 0 && (
          <>
            <ul className="mt-3 divide-y divide-line rounded-lg border border-line">
              {poll.options.map((o) => {
                const answers = o.yes + o.maybe + o.no
                const ruledOut = thisYear.filter((b) => b.blocking && overlaps(o, b))
                return (
                  <li key={o.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 basis-64">
                      <span className="font-semibold">{rangeLabel(o)}</span>
                      <span className="text-muted">
                        {' '}
                        · {DAYS[weekday(o.startDate)].slice(0, 3)} to {DAYS[weekday(o.endDate)].slice(0, 3)} · {daysInRange(o.startDate, o.endDate) - 1} nights
                      </span>
                      <span className="block text-xs text-muted">
                        {answers ? `${o.yes} yes · ${o.maybe} maybe · ${o.no} no` : 'No answers yet'}
                      </span>
                      {answers > 0 && (
                        <span className="mt-1 block space-y-0.5 text-[13px]">
                          {(
                            [
                              ['Yes', o.yesNames, 'text-pine'],
                              ['Maybe', o.maybeNames, 'text-bark'],
                              ['No', o.noNames, 'text-ember'],
                              ['No answer for this one', o.waitingNames.filter((n) => !silent.has(n)), 'text-muted'],
                            ] as const
                          )
                            .filter(([, names]) => names.length > 0)
                            .map(([label, names, colour]) => (
                              <span key={label} className="block">
                                <span className={`font-semibold ${colour}`}>{label}:</span> {names.join(', ')}
                              </span>
                            ))}
                        </span>
                      )}
                      {ruledOut.length > 0 && (
                        <span className="mt-0.5 block text-xs font-semibold text-ember">
                          Touches a blackout: {ruledOut.map((b) => `${rangeLabel(b)}${b.note ? ` (${b.note})` : ''}`).join('; ')}
                        </span>
                      )}
                    </span>
                    <ActionButton
                      action={removeDateOptionByHand.bind(null, o.id)}
                      variant="quiet"
                      size="sm"
                      confirm={answers ? `Remove ${rangeLabel(o)} and its ${answers} ${answers === 1 ? 'answer' : 'answers'}?` : undefined}
                    >
                      Remove
                    </ActionButton>
                  </li>
                )
              })}
            </ul>
            <p className="mt-2 text-xs text-muted">Removing an option also removes the answers given for it. The other options keep theirs.</p>
          </>
        )}

        <h3 className="mt-5 text-base font-semibold">Add one option</h3>
        <ActionForm action={addDateOptionByHand} className="mt-2" successMessage={null} resetOnSuccess>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field label="First day">
              <input type="date" name="startDate" required min={`${trip.year}-01-01`} max={`${trip.year}-12-31`} className={inputClass} />
            </Field>
            <Field label="Last day">
              <input type="date" name="endDate" required min={`${trip.year}-01-01`} max={`${trip.year + 1}-01-15`} className={inputClass} />
            </Field>
            <Button type="submit" size="sm" className="col-span-2 h-11 sm:col-span-1">
              Add option
            </Button>
          </div>
        </ActionForm>

        {poll.options.length > 0 ? (
          <details className="mt-5 border-t border-line pt-3 text-sm">
            <summary className="cursor-pointer font-semibold text-lake">Rebuild the set from a date range</summary>
            <p className="mt-2 text-muted">
              Builds one option per week in the range, skipping blackout dates. Options that are still in the new set keep their answers. Options that are not
              in it are removed, along with the answers given for them.
            </p>
          <ActionForm action={makeDateOptions} className="mt-3 grid grid-cols-2 gap-3">
            <Field label="From">
              <input type="date" name="from" defaultValue={`${trip.year}-06-01`} className={inputClass} />
            </Field>
            <Field label="To">
              <input type="date" name="to" defaultValue={`${trip.year}-08-31`} className={inputClass} />
            </Field>
            <Field label="Trips start on">
              <select name="startWeekday" defaultValue="3" className={inputClass}>
                {DAYS.map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Nights">
              <input type="number" name="nights" min={1} max={10} defaultValue={4} className={inputClass} />
            </Field>
            {poll.options.length > 0 && (
              <label className="col-span-2 flex items-center gap-2 text-sm">
                <input type="checkbox" name="confirmReplace" className="h-4 w-4 accent-ember" />
                Rebuild the set. Options that drop out lose their answers.
              </label>
            )}
            <div className="col-span-2">
              <Button type="submit" size="sm">
                {poll.options.length ? 'Rebuild options' : 'Generate options'}
              </Button>
            </div>
          </ActionForm>
          </details>
        ) : (
          <>
            <h3 className="mt-5 text-base font-semibold">Generate a set</h3>
            <p className="text-sm text-muted">One option for each week in the range, skipping any that touch a blackout date.</p>
          <ActionForm action={makeDateOptions} className="mt-3 grid grid-cols-2 gap-3">
            <Field label="From">
              <input type="date" name="from" defaultValue={`${trip.year}-06-01`} className={inputClass} />
            </Field>
            <Field label="To">
              <input type="date" name="to" defaultValue={`${trip.year}-08-31`} className={inputClass} />
            </Field>
            <Field label="Trips start on">
              <select name="startWeekday" defaultValue="3" className={inputClass}>
                {DAYS.map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Nights">
              <input type="number" name="nights" min={1} max={10} defaultValue={4} className={inputClass} />
            </Field>
            {poll.options.length > 0 && (
              <label className="col-span-2 flex items-center gap-2 text-sm">
                <input type="checkbox" name="confirmReplace" className="h-4 w-4 accent-ember" />
                Rebuild the set. Options that drop out lose their answers.
              </label>
            )}
            <div className="col-span-2">
              <Button type="submit" size="sm">
                {poll.options.length ? 'Rebuild options' : 'Generate options'}
              </Button>
            </div>
          </ActionForm>
          </>
        )}
        <p className="mt-3 text-sm text-muted">Lock the winning dates from the Dates page.</p>
      </Card>
    </div>
  )
}
