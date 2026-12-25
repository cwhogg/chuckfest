import { rangeLabel } from './dates'
import { loadedOnArrival } from './email-open'
import { STAGE_NAMES } from './stage-guide'
import type { TripStage } from '@/db/schema'

type Details = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const num = (v: unknown) => (typeof v === 'number' ? v : 0)
const range = (d: Details) => (str(d.startDate) && str(d.endDate) ? rangeLabel({ startDate: str(d.startDate), endDate: str(d.endDate) }) : str(d.startDate))
/** "an iPhone", "a Mac", or "their phone" when the device is not known. */
const aDevice = (d: Details) => {
  const device = str(d.device)
  if (!device || device === 'Unknown device') return 'their phone'
  return `${/^[aeiou]/i.test(device) ? 'an' : 'a'} ${device}`
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** ", for Alex Fisch" when an admin did something on a member's behalf. */
const forWhom = (d: Details, names: { member?: (id: string) => string | undefined }) => {
  const id = str(d.for)
  return id ? `, for ${names.member?.(id) ?? 'another member'}` : ''
}

const ANSWER: Record<string, string> = { yes: 'Yes', maybe: 'Maybe', no: 'No' }
const GOING: Record<string, string> = { in: "they're in", maybe: 'maybe', out: "they're out" }

/**
 * One line of plain English for an entry in the activity log. `names` turns member and
 * site ids found in the details into names; an id it does not know is left out.
 */
export function describeAction(action: string, details: Details, names: { member?: (id: string) => string | undefined; site?: (id: string) => string | undefined } = {}): string {
  const member = names.member?.(str(details.memberId))
  const site = str(details.siteName) || names.site?.(str(details.siteId))
  switch (action) {
    case 'auth.sign_in': {
      const device = str(details.device)
      const via = str(details.method) ? ` with ${str(details.method)}` : ''
      if (device === 'Automated check') return `Signed in${via} by an automated check`
      if (!device || device === 'Unknown device') return `Signed in${via}`
      return `Signed in${via} on ${/^[aeiou]/i.test(device) ? 'an' : 'a'} ${device}`
    }
    case 'admin.email_copies':
      return details.on ? 'Asked for a copy of every email sent from Admin' : 'Stopped getting copies of emails sent from Admin'
    case 'email.open':
      return loadedOnArrival(details.secondsAfterSend)
        ? `Their mail service loaded the email "${str(details.subject)}" as it arrived (not a sign it was read)`
        : `Opened the email "${str(details.subject)}"`
    case 'dates.answer':
      return `Answered ${ANSWER[str(details.status)] ?? str(details.status)} for ${range(details)}`
    case 'dates.note':
      return details.cleared ? `Removed their note on ${range(details)}` : `Added a note on ${range(details)}: "${str(details.text)}"`
    case 'dates.clear_answers':
      return `Cleared their date answers (${Number(details.count) || 0}), to answer again`
    case 'sites.vote':
      return details.voted === false ? `Took back their vote for ${site ?? 'a site'}` : `Voted for ${site ?? 'a site'}`
    case 'sites.downvote':
      return details.removed ? `Took back their vote against ${site ?? 'a site'}` : `Voted against ${site ?? 'a site'}: "${str(details.note)}"`
    case 'push.on':
      return `Turned on notifications on ${aDevice(details)}${details.installed ? ', in the Home Screen app' : ', in the browser'}`
    case 'push.off':
      return `Turned off notifications on ${aDevice(details)}`
    case 'map.saved':
      return `Saved the trip map on ${aDevice(details)}${details.installed ? ', in the Home Screen app' : ', in the browser'}`
    case 'map.offline_ok':
      return `Opened the saved trip map with no signal on ${aDevice(details)}: it works`
    case 'map.missing':
      return `The saved trip map was gone from ${aDevice(details)} (the phone cleared it)`
    case 'map.removed':
      return `Removed the saved trip map from ${aDevice(details)}`
    case 'map.trip_area':
      return details.removed ? 'Removed the trip map area' : `Set the trip map area "${str(details.name)}" (version ${num(details.version) || 1})`
    case 'map.audience':
      return details.audience === 'everyone' ? 'Switched the trip map download on for every member' : 'Limited the trip map download to admins'
    case 'trip.attendance':
      return `Said ${GOING[str(details.status)] ?? str(details.status)}`
    case 'trip.stage':
      return `Moved the stage to "${STAGE_NAMES[str(details.stage) as TripStage] ?? str(details.stage)}"`
    case 'trip.settings':
      return str(details.datePollDeadline) ? `Set the date poll deadline to ${str(details.datePollDeadline)}` : 'Changed the deadlines or voting settings'
    case 'trip.create':
      return 'Started the trip year'
    case 'trip.archive':
      return 'Archived the trip into History'
    case 'trip.reopen':
      return 'Reopened the archived trip'
    case 'trip.reset':
      return 'Reset trip planning'
    case 'trip.logistics':
      return 'Updated the trip logistics'
    case 'blackouts.add':
      return `Added ${plural(num(details.count) || 1, 'blackout date entry').replace('entrys', 'entries')}`
    case 'supplies.add':
      return `Added ${str(details.name)} to the shared ${str(details.kind) || 'gear'} list${forWhom(details, names)}`
    case 'supplies.bring':
      return `${Number(details.quantity) > 0 ? `Is bringing ${Number(details.quantity)} × ${str(details.name)}` : `Is no longer bringing ${str(details.name)}`}${forWhom(details, names)}`
    case 'supplies.edit':
      return `Edited ${str(details.name)} in their saved ${str(details.kind) || 'gear'}${forWhom(details, names)}`
    case 'supplies.remove':
      return `Removed ${str(details.name)} from their saved items${forWhom(details, names)}`
    case 'supplies.category':
      return `Changed the ${str(details.kind)} category ${str(details.name)}`
    case 'supplies.need':
      return 'Set how many of a shared item are needed'
    case 'dose.set':
      return `${details.cleared ? 'Cleared' : 'Updated'} ${details.for ? 'a dose plan' : 'their dose plan'}${forWhom(details, names)}`
    case 'dose.product':
      return `Saved the dose product ${str(details.name)}`
    case 'dose.product_remove':
      return `Removed the dose product ${str(details.name)}`
    case 'dose.notes':
      return 'Edited the dose notes'
    case 'map.track_add': {
      const from = [num(details.year) || '', str(details.location)].filter(Boolean).join(' · ')
      return `Shared the track file ${str(details.name)} on the map${from ? `, from ${from}` : ''} (${plural(num(details.tracks), 'track')}, ${plural(num(details.waypoints), 'waypoint')})`
    }
    case 'map.track_label': {
      const from = [num(details.year) || '', str(details.location)].filter(Boolean).join(' · ')
      return from ? `Labelled the track file ${str(details.name)} as ${from}` : `Removed the year and place from the track file ${str(details.name)}`
    }
    case 'map.track_remove':
      return `Removed the track file ${str(details.name)} from the map`
    case 'blackouts.edit':
      return `Reworded the reason for the date to avoid on ${range(details)}`
    case 'blackouts.yearly':
      return details.yearly ? 'Set a date to avoid to repeat every year' : 'Set a date to avoid to apply to one year only'
    case 'dates.world_cup':
      return details.cleared ? 'Cleared the World Cup final weekend' : `Set the World Cup final weekend to ${str(details.startDate)}`
    case 'blackouts.remove':
      return 'Removed a blackout date entry'
    case 'dates.generate':
      return `Built the date options: ${plural(num(details.count), 'option')}${Array.isArray(details.removed) && details.removed.length ? `, ${details.removed.length} removed` : ''}`
    case 'dates.add_option':
      return `Added the date option ${range(details)}`
    case 'dates.remove_option':
      return `Removed the date option ${range(details)}${num(details.answers) ? `, with ${plural(num(details.answers), 'answer')}` : ''}`
    case 'email.one_off':
      return `Sent a one-off email to ${str(details.to) || 'a member'}: "${str(details.subject)}"`
    case 'dates.tentative':
      return `Told everyone the tentative dates are ${range(details)}`
    case 'dates.lock':
      return `Locked the dates ${range(details)}`
    case 'dates.unlock':
      return 'Unlocked the dates'
    case 'site.choose':
      return site ? `Chose the site: ${site}` : 'Changed the chosen site'
    case 'site.create':
      return `Added a site${site ? `: ${site}` : ''}`
    case 'site.update':
      return `Edited a site${site ? `: ${site}` : ''}`
    case 'sites.permit_rules_update':
      return 'Corrected the permit rules for the sites'
    case 'member.add':
      return `Added a member${member ? `: ${member}` : ''}`
    case 'member.update':
      return `Edited a member${member ? `: ${member}` : ''}`
    case 'member.roster_update':
      return 'Updated the roster'
    case 'member.email_change':
      return 'Changed their email address'
    case 'member.personal_link_reissue':
      return `Replaced a personal link${member ? ` for ${member}` : ''}`
    case 'history.add':
      return 'Added a past trip'
    case 'history.update':
      return 'Edited past trips'
    case 'history.delete':
      return 'Deleted a past trip'
    case 'idea.decline':
      return 'Declined a hike idea'
    case 'permits.sync':
      return 'Refreshed the permit windows'
    case 'permits.attempt.add':
      return `Signed ${member ?? 'someone'} up for a permit day`
    case 'permits.attempt.remove':
      return `Took ${member ?? 'someone'} off a permit day`
    case 'permits.outcome':
      return 'Logged a permit result'
    case 'lottery.delete':
      return 'Deleted a lottery entry'
    default:
      return action.replace(/[._]/g, ' ')
  }
}

/** Activity that is a member using the app, as opposed to an admin changing the setup. */
export const MEMBER_ACTIONS = ['auth.sign_in', 'email.open', 'dates.answer', 'sites.vote', 'sites.downvote', 'trip.attendance', 'map.saved', 'map.offline_ok', 'map.missing', 'map.removed', 'push.on', 'push.off']
