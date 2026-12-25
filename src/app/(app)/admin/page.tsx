import { requireAdmin } from '@/server/session'
import { TRIP_STAGES } from '@/db/schema'
import { getActiveTrip, getDatePoll, getTentativeDates } from '@/server/trips'
import { STAGE_GUIDE, STAGE_NAMES } from '@/lib/stage-guide'
import { Button, Card, Field, inputClass, cn } from '@/components/ui'
import { ActionButton } from '@/components/action-button'
import { ActionForm } from '@/components/action-form'
import { sendingProblems } from '@/server/health'
import { datedButUndecided, datedMembers, silentMembers, wantsEmailCopies } from '@/server/jobs'
import { pushRoster } from '@/server/push'
import { rangeLabel } from '@/lib/dates'
import { longRange, weekOf } from '@/emails/messages'
import { shortName } from '@/lib/names'
import { announce, askAboutSites, askIfGoing, changeStage, chaseIfGoing, changeStageFromForm, copyMeOnEmails, invite, kickOffSites, reopenArchivedTrip, saveTripSettings, startTrip } from './actions'
import { TentativeDatesSender } from './tentative-dates-sender'
import { FirmNoAsker } from './firm-no-asker'

export const metadata = { title: 'Admin' }

export default async function AdminTripPage() {
  const admin = await requireAdmin()
  const [trip, problems, getsCopies] = await Promise.all([getActiveTrip(), sendingProblems(), wantsEmailCopies(admin.id)])
  const warnings = problems.length > 0 && (
    <Card className="border-ember bg-ember-soft">
      <h2 className="text-base font-semibold text-ember">Messages may not be reaching people</h2>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-ink">
        {problems.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <p className="mt-2 text-sm">
        <a href="/admin/messages" className="font-semibold text-lake">
          Open the message log
        </a>
      </p>
    </Card>
  )

  if (!trip || trip.stage === 'archive') {
    const next = (trip?.year ?? new Date().getFullYear()) + 1
    return (
      <div className="max-w-md space-y-5">
      {warnings}
      {trip && (
        <Card>
          <h2 className="text-lg font-semibold">Chuckfest {trip.year} is archived</h2>
          <p className="mt-1 text-sm text-muted">Archived by mistake? Reopening puts it back at the &ldquo;Trip&rdquo; stage. Its History entry stays and is updated when you archive again.</p>
          <div className="mt-3">
            <ActionButton action={reopenArchivedTrip} variant="secondary" size="sm" confirm={`Reopen Chuckfest ${trip.year}?`}>
              Reopen Chuckfest {trip.year}
            </ActionButton>
          </div>
        </Card>
      )}
      <Card>
        <h1 className="text-xl font-semibold">Start the next trip</h1>
        <p className="mt-1 text-sm text-muted">Creates the trip year. Nothing is sent until you invite people.</p>
        <ActionForm action={startTrip} className="mt-3 flex items-end gap-2" successMessage={null}>
          <Field label="Year">
            <input name="year" type="number" defaultValue={next} className={`${inputClass} w-32`} />
          </Field>
          <Button type="submit">Start {next}</Button>
        </ActionForm>
      </Card>
      </div>
    )
  }

  const current = TRIP_STAGES.indexOf(trip.stage)
  // While dates are being picked: who has entered nothing at all, and so would get the "are you going?" email.
  const silent = trip.stage === 'dates' ? await silentMembers(trip.id) : null
  // And who picked dates but never answered "Are you going?": they get the cheekier one.
  const undecided = trip.stage === 'dates' ? await datedButUndecided(trip.id) : null
  // Until a site is chosen: who has picked dates, and so is ready to look at where to go.
  const dated = !trip.siteId && (trip.stage === 'dates' || trip.stage === 'site') ? await datedMembers(trip.id) : null
  // Who also gets each message as a notification on their phone.
  const withPush = await pushRoster()
  // While the dates are open: the windows in the poll, and the one already announced as tentative, if any.
  const [poll, tentative] = trip.startDate ? [null, null] : await Promise.all([getDatePoll(trip.id, admin.id), getTentativeDates(trip.id)])
  // Every No in the poll: an admin can ask one person whether theirs is final.
  const everyName = poll ? [...new Set(poll.options.flatMap((o) => [...o.yesNames, ...o.maybeNames, ...o.noNames, ...o.waitingNames]))] : []
  const nos = poll
    ? poll.options.flatMap((o) => o.nos.map((m) => ({ key: `${m.id}:${o.id}`, memberId: m.id, name: m.name, short: shortName(m.name, everyName), dates: rangeLabel(o), week: weekOf(o) })))
    : []
  const guide = STAGE_GUIDE[trip.stage]
  const nextStage = TRIP_STAGES[current + 1] as (typeof TRIP_STAGES)[number] | undefined
  return (
    <div className="space-y-6">
      {warnings}
      <section>
        <h1 className="text-2xl font-semibold">Chuckfest {trip.year}</h1>
        <p className="mt-1 text-sm text-muted">
          The stage decides what members are asked to do on Home and which reminders go out. It usually moves on by itself as you work through the tabs.
        </p>
        <ol className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-7" aria-label="Trip stages">
          {TRIP_STAGES.map((s, i) => (
            <li
              key={s}
              aria-current={i === current ? 'step' : undefined}
              className={cn(
                'rounded-lg border px-2.5 py-2 text-sm',
                i === current ? 'border-gold bg-gold-soft' : i < current ? 'border-pine-soft bg-pine-soft' : 'border-line bg-card',
              )}
            >
              <p className={cn('font-semibold', i > current && 'text-muted')}>
                {i + 1}. {STAGE_NAMES[s]}
              </p>
              <p className={cn('text-xs', i === current ? 'font-semibold text-bark' : i < current ? 'text-pine' : 'text-muted')}>
                {i === current ? 'You are here' : i < current ? 'Done' : i === current + 1 ? 'Next' : '\u00a0'}
              </p>
            </li>
          ))}
        </ol>
        <Card className="mt-3">
          <dl className="grid gap-x-4 gap-y-2 text-[15px] sm:grid-cols-[auto_1fr]">
            <dt className="font-semibold">Now: {STAGE_NAMES[trip.stage]}</dt>
            <dd>{guide.now}</dd>
            {guide.next && nextStage && (
              <>
                <dt className="font-semibold">Next: {STAGE_NAMES[nextStage]}</dt>
                <dd>
                  {guide.next.how}{' '}
                  {guide.next.href && (
                    <a href={guide.next.href} className="font-semibold text-lake">
                      {guide.next.linkLabel}
                    </a>
                  )}
                  {!guide.next.auto && (
                    <span className="mt-2 block">
                      <ActionButton
                        action={changeStage.bind(null, nextStage)}
                        size="sm"
                        confirm={nextStage === 'archive' ? `Archive Chuckfest ${trip.year} into History? This ends planning for ${trip.year}.` : undefined}
                      >
                        {nextStage === 'archive' ? `Archive Chuckfest ${trip.year}` : `Move on to ${STAGE_NAMES[nextStage]}`}
                      </ActionButton>
                    </span>
                  )}
                </dd>
              </>
            )}
          </dl>
          <details className="mt-4 border-t border-line pt-3 text-sm">
            <summary className="cursor-pointer font-semibold text-lake">Change the stage by hand</summary>
            <p className="mt-2 text-muted">
              Use this to go back a step or skip ahead. It changes what members are asked and which reminders go out. It does not delete dates, votes or
              anything else.
            </p>
            <ActionForm action={changeStageFromForm} className="mt-2" successMessage={null}>
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Stage">
                  <select name="stage" defaultValue={trip.stage} key={trip.stage} className={inputClass}>
                    {TRIP_STAGES.filter((s) => s !== 'archive').map((s, i) => (
                      <option key={s} value={s}>
                        {i + 1}. {STAGE_NAMES[s]}
                        {s === trip.stage ? ' (now)' : ''}
                      </option>
                    ))}
                  </select>
                </Field>
                <Button type="submit" size="sm" variant="secondary" className="h-11">
                  Change stage
                </Button>
              </div>
            </ActionForm>
            {nextStage !== 'archive' && (
              <div className="mt-3">
                <ActionButton
                  action={changeStage.bind(null, 'archive')}
                  variant="quiet"
                  size="sm"
                  className="-ml-3"
                  confirm={`Archive Chuckfest ${trip.year} into History? This ends planning for ${trip.year}.`}
                >
                  Archive Chuckfest {trip.year}
                </ActionButton>
              </div>
            )}
          </details>
        </Card>
      </section>

      <Card>
        <h2 className="text-lg font-semibold">Deadlines and voting</h2>
        <ActionForm action={saveTripSettings} className="mt-3 grid gap-3 sm:grid-cols-4">
          <Field label="Date poll closes">
            <input type="date" name="datePollDeadline" defaultValue={trip.datePollDeadline ?? ''} className={inputClass} />
          </Field>
          <Field label="Site vote closes">
            <input type="date" name="sitePollDeadline" defaultValue={trip.sitePollDeadline ?? ''} className={inputClass} />
          </Field>
          <Field label="Confirm attendance by">
            <input type="date" name="attendanceDeadline" defaultValue={trip.attendanceDeadline ?? ''} className={inputClass} />
          </Field>
          <Field label="Site votes per member">
            <input type="number" name="maxSiteVotes" min={1} max={20} defaultValue={trip.maxSiteVotes} className={inputClass} />
          </Field>
          <div className="sm:col-span-4">
            <Button type="submit" size="sm">
              Save
            </Button>
          </div>
        </ActionForm>
        <p className="mt-2 text-xs text-muted">Members who haven&apos;t answered get reminders at 9am Pacific, 3 days and 1 day before each deadline.</p>
      </Card>

      <Card>
        <h2 className="text-lg font-semibold">Invite and remind</h2>
        <p className="text-sm text-muted">
          Each message goes by email with the member&apos;s one-tap sign-in link, and as a notification to anyone who has turned those on.{' '}
          {withPush.length
            ? `Notifications are on for ${withPush.length}: ${withPush.map((m) => m.name.split(' ')[0]).join(', ')}.`
            : 'Nobody has turned notifications on yet; they can from Home or their profile.'}
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-paper px-3 py-2 text-sm">
          <p>
            {getsCopies ? (
              <>
                <span className="font-semibold text-pine">You get a copy</span> of every email sent from here, so you can see what members received.
              </>
            ) : (
              'Want to see exactly what members receive?'
            )}
          </p>
          <ActionButton action={copyMeOnEmails.bind(null, !getsCopies)} variant="quiet" size="sm">
            {getsCopies ? 'Stop my copies' : 'Email me a copy of everything sent from here'}
          </ActionButton>
        </div>
        <div className="mt-3 divide-y divide-line">
          {(
            [
              ['dates', 'Date poll', null, 'Invite everyone to the date poll?'],
              ['sites', 'Site selection', '"Invite everyone" kicks it off: how voting works, how the votes rank the sites, voting against a site and suggesting a hike. Opens the Sites page.', 'Email everyone "Time to pick where we go"?'],
              ['attendance', 'Final headcount', 'For later, once the dates and site are set: asks people to confirm whether they are in. Opens the Trip page.', 'Email everyone asking for the final headcount?'],
            ] as const
          ).map(([kind, label, note, confirm]) => (
            <div key={kind} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 max-w-xl">
                <p className="font-semibold">{label}</p>
                {note && <p className="text-sm text-muted">{note}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <ActionButton action={kind === 'sites' ? kickOffSites : invite.bind(null, kind, false)} requireCurrent size="sm" confirm={confirm}>
                  Invite everyone
                </ActionButton>
                <ActionButton action={invite.bind(null, kind, true)} requireCurrent size="sm" variant="secondary">
                  Remind non-responders
                </ActionButton>
              </div>
            </div>
          ))}
          {poll && poll.options.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 max-w-xl">
                <p className="font-semibold">Tentative dates: last chance to vote</p>
                <p className="text-sm text-muted">
                  Tells everyone which dates are the likely ones and that this is the last chance to vote
                  {trip.datePollDeadline ? '' : ' (set "Date poll closes" above and the email names the day)'}. Each person&apos;s email says what they answered
                  for those dates. Opens the Dates page, where those dates are then marked &ldquo;Tentative&rdquo;.
                  {tentative ? ` Already sent for ${rangeLabel(tentative)}.` : ''}
                </p>
              </div>
              <TentativeDatesSender
                options={poll.options.map((o) => ({ id: o.id, label: `${rangeLabel(o)} (${o.yes} yes, ${o.maybe} maybe, ${o.no} no)`, dates: longRange(o) }))}
                announced={tentative?.id ?? null}
                people={poll.memberCount}
              />
            </div>
          )}
          {nos.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 max-w-xl">
                <p className="font-semibold">Ask one person if a No is final</p>
                <p className="text-sm text-muted">
                  For a week that works for nearly everyone else. Thanks them for answering, asks whether that week is absolutely a no, and says it is the
                  week that works best for the rest of the core {poll!.memberCount - poll!.missing.length} (everyone who has answered the poll). It can
                  also say who else is being asked about another week. Goes to that one person. Opens the Dates page.
                </p>
              </div>
              <FirmNoAsker nos={nos} />
            </div>
          )}
          {silent && (
            <div className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 max-w-xl">
                <p className="font-semibold">Are you going?</p>
                <p className="text-sm text-muted">
                  {silent.length
                    ? `A short email asking for Yes, Maybe or No. It goes to the ${silent.length} who ${silent.length === 1 ? 'has' : 'have'} entered nothing yet: ${silent.map((m) => m.name).join(', ')}.`
                    : 'A short email asking for Yes, Maybe or No. Everyone has entered something, so there is nobody to send it to.'}
                </p>
              </div>
              <ActionButton
                action={askIfGoing}
                requireCurrent
                size="sm"
                variant="secondary"
                disabled={!silent.length}
                confirm={`Email ${silent.length} ${silent.length === 1 ? 'person' : 'people'} "Please tell us if you are going!"?`}
              >
                Ask if they&apos;re going
              </ActionButton>
            </div>
          )}
          {undecided && (
            <div className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 max-w-xl">
                <p className="font-semibold">Picked dates, but are they going?</p>
                <p className="text-sm text-muted">
                  {undecided.length
                    ? `A cheekier email for the ${undecided.length} who answered the date poll but ${undecided.length === 1 ? 'has' : 'have'} not said Yes, Maybe or No: ${undecided.map((m) => m.name).join(', ')}.`
                    : 'A cheekier email for people who answered the date poll but have not said Yes, Maybe or No. Right now that is nobody.'}
                </p>
              </div>
              <ActionButton
                action={chaseIfGoing}
                requireCurrent
                size="sm"
                variant="secondary"
                disabled={!undecided.length}
                confirm={`Email ${undecided.length} ${undecided.length === 1 ? 'person' : 'people'} "You picked dates, but are you coming?"?`}
              >
                Chase them
              </ActionButton>
            </div>
          )}
          {dated && (
            <div className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 max-w-xl">
                <p className="font-semibold">Picked dates: now look at sites</p>
                <p className="text-sm text-muted">
                  {dated.length
                    ? `Asks them to vote for sites, vote against any they don't want, or suggest a new one. It goes to the ${dated.length} who ${dated.length === 1 ? 'has' : 'have'} picked dates: ${dated.map((m) => m.name).join(', ')}.`
                    : 'Asks people who have picked dates to vote on sites or suggest one. Nobody has picked dates yet.'}
                </p>
              </div>
              <ActionButton
                action={askAboutSites}
                requireCurrent
                size="sm"
                variant="secondary"
                disabled={!dated.length}
                confirm={`Email ${dated.length} ${dated.length === 1 ? 'person' : 'people'} "Help pick where we go"?`}
              >
                Ask them to look at sites
              </ActionButton>
            </div>
          )}
        </div>
      </Card>

      <Card>
        <h2 className="text-lg font-semibold">Announce a decision</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <ActionButton action={announce.bind(null, 'dates')} requireCurrent variant="secondary" size="sm" confirm="Tell everyone the dates are set?">
            Dates are set
          </ActionButton>
          <ActionButton action={announce.bind(null, 'site')} requireCurrent variant="secondary" size="sm" confirm="Tell everyone the site?">
            Site is chosen
          </ActionButton>
          <ActionButton action={announce.bind(null, 'permit')} requireCurrent variant="secondary" size="sm" confirm="Tell everyone we have the permit?">
            Permit secured
          </ActionButton>
        </div>
      </Card>
    </div>
  )
}
