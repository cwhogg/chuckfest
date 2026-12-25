import { getActiveTrip, getDatePoll, getTentativeDates } from '@/server/trips'
import { Card } from '@/components/ui'
import { ActionButton } from '@/components/action-button'
import { EmailPreview } from '@/components/email-preview'
import { datedButUndecided, datedMembers, silentMembers, wantsEmailCopies } from '@/server/jobs'
import { pushRoster } from '@/server/push'
import { rangeLabel } from '@/lib/dates'
import { longRange } from '@/emails/messages'
import { announce, askAboutSites, askIfGoing, chaseIfGoing, copyMeOnEmails, invite, kickOffSites, showSitesKickoffEmail } from '../actions'
import { TentativeDatesSender } from '../tentative-dates-sender'

/**
 * Every email an admin can send to members by hand: invitations, reminders, one-off asks and
 * announcements. Each row says who it goes to; the newer ones can be previewed first.
 */
export async function SendToMembers({ adminId }: { adminId: string }) {
  const trip = await getActiveTrip()
  if (!trip || trip.stage === 'archive') {
    return (
      <Card>
        <h2 className="text-lg font-semibold">Invite and remind</h2>
        <p className="mt-1 text-sm text-muted">There is no trip being planned, so there is nothing to send. Start the next trip on the Trip tab.</p>
      </Card>
    )
  }
  const getsCopies = await wantsEmailCopies(adminId)
  // While dates are being picked: who has entered nothing at all, and so would get the "are you going?" email.
  const silent = trip.stage === 'dates' ? await silentMembers(trip.id) : null
  // And who picked dates but never answered "Are you going?": they get the cheekier one.
  const undecided = trip.stage === 'dates' ? await datedButUndecided(trip.id) : null
  // Until a site is chosen: who has picked dates, and so is ready to look at where to go.
  const dated = !trip.siteId && (trip.stage === 'dates' || trip.stage === 'site') ? await datedMembers(trip.id) : null
  // Who also gets each message as a notification on their phone.
  const withPush = await pushRoster()
  // While the dates are open: the windows in the poll, and the one already announced as tentative, if any.
  const [poll, tentative] = trip.startDate ? [null, null] : await Promise.all([getDatePoll(trip.id, adminId), getTentativeDates(trip.id)])
  return (
    <>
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
              ['sites', 'Site selection', '"Invite everyone" kicks it off (Preview shows that email): how voting works, how the votes rank the sites, voting against a site and suggesting a hike. Opens the Sites page.', 'Email everyone "Time to pick where we go"?'],
              ['attendance', 'Final headcount', 'For later, once the dates and site are set: asks people to confirm whether they are in. Opens the Trip page.', 'Email everyone asking for the final headcount?'],
            ] as const
          ).map(([kind, label, note, confirm]) => (
            <div key={kind} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 max-w-xl">
                <p className="font-semibold">{label}</p>
                {note && <p className="text-sm text-muted">{note}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                {kind === 'sites' && <EmailPreview load={showSitesKickoffEmail} />}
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
    </>
  )
}
