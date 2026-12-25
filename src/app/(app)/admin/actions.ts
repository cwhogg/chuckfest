'use server'

import { revalidatePath } from 'next/cache'
import { eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { dateOptions } from '@/db/schema'
import { TRIP_STAGES, type TripStage, type TripLogistics } from '@/db/schema'
import { adminOrThrow } from '@/server/session'
import { attempt } from '@/server/result'
import {
  addBlackouts,
  audit,
  blackoutsFor,
  addDateOption,
  archiveTrip,
  chooseSite,
  createTrip,
  generateDateOptions,
  getActiveTrip,
  getDatePoll,
  listBlackouts,
  removeBlackout,
  removeDateOption,
  setBlackoutYearly,
  setWorldCupFinal,
  reopenTrip,
  setStage,
  updateLogistics,
  updateTripSettings,
} from '@/server/trips'
import { checkBlackout, daysInRange, parseBlackouts } from '@/lib/blackouts'
import { sendGoingAsk, sendGoingChase, sendPollInvites, sendSitesAsk, sendFirmNoAsk, sendSitesKickoff, sendTentativeDates, deliver, describeDelivery, linkFor, setEmailCopies, summarize } from '@/server/jobs'
import { decisionLocked, type PollKind } from '@/emails/messages'
import { listMembers } from '@/server/members'
import { refreshPermitWindows } from '@/server/permits'
import type { SendResult } from '@/server/notify'
import { getSite } from '@/server/sites'
import { overlaps, rangeLabel } from '@/lib/dates'
import { stageChangeNote } from '@/lib/stage-guide'

const all = () => revalidatePath('/', 'layout')

async function trip() {
  const t = await getActiveTrip()
  if (!t) throw new Error('Create a trip first')
  return t
}

const txt = (f: FormData, k: string) => String(f.get(k) ?? '').trim() || null
const isoDate = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)

export async function startTrip(formData: FormData) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const year = Number(formData.get('year'))
    if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new Error('Pick a valid year')
    await createTrip(admin.id, year)
    all()
  })
}

export async function changeStage(stage: TripStage) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    if (!TRIP_STAGES.includes(stage)) throw new Error('Unknown stage')
    const t = await trip()
    if (stage === 'archive') await archiveTrip(admin.id, t.id)
    else await setStage(admin.id, t.id, stage)
    all()
    if (stage === 'archive') return
    const { options } = await getDatePoll(t.id, admin.id)
    return stageChangeNote(stage, t, options.length)
  })
}

/** The "change the stage by hand" form on the Trip tab. */
export async function changeStageFromForm(formData: FormData) {
  const stage = String(formData.get('stage') ?? '') as TripStage
  if (stage === 'archive') return attempt(async () => Promise.reject(new Error('Use the Archive button to archive the trip.')))
  return changeStage(stage)
}

export async function reopenArchivedTrip() {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const t = await trip()
    await reopenTrip(admin.id, t.id)
    all()
  })
}

export async function saveTripSettings(formData: FormData) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const t = await trip()
    const maxVotes = Number(formData.get('maxSiteVotes'))
    await updateTripSettings(admin.id, t.id, {
      datePollDeadline: isoDate(txt(formData, 'datePollDeadline')),
      sitePollDeadline: isoDate(txt(formData, 'sitePollDeadline')),
      attendanceDeadline: isoDate(txt(formData, 'attendanceDeadline')),
      maxSiteVotes: Number.isInteger(maxVotes) && maxVotes >= 1 && maxVotes <= 20 ? maxVotes : t.maxSiteVotes,
    })
    all()
  })
}

export async function makeDateOptions(formData: FormData) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const t = await trip()
    const from = isoDate(txt(formData, 'from'))
    const to = isoDate(txt(formData, 'to'))
    const startWeekday = Number(formData.get('startWeekday'))
    const nights = Number(formData.get('nights'))
    if (!from || !to || from > to) throw new Error('Pick a valid date range')
    if (!(startWeekday >= 0 && startWeekday <= 6) || !(nights >= 1 && nights <= 10)) throw new Error('Check the start day and trip length')
    const [{ n: existing }] = await db.select({ n: sql<number>`count(*)::int` }).from(dateOptions).where(eq(dateOptions.tripYearId, t.id))
    if (existing > 0 && formData.get('confirmReplace') !== 'on') throw new Error('Tick the box to confirm rebuilding the options.')
    const made = await generateDateOptions(admin.id, t.id, { from, to, startWeekday, nights })
    const n = made.count
    // Generating the windows is what opens the poll, so the stage moves with it.
    const opened = n > 0 && t.stage === 'kickoff'
    if (opened) await setStage(admin.id, t.id, 'dates')
    all()
    const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`
    return [
      existing > 0 ? `${plural(n, 'date option')} in the poll now.` : `${plural(n, 'date option')} created.`,
      existing > 0 ? `Kept ${made.kept} with their answers, added ${made.added}, removed ${made.removed}.` : '',
      made.answersLost > 0 ? `${plural(made.answersLost, 'answer')} went with the removed options; they are recorded in the audit log.` : '',
      opened ? 'The poll is open: the stage moved to "Pick dates". Invite everyone from the Trip tab.' : '',
    ]
      .filter(Boolean)
      .join(' ')
  })
}

/** Add one date option by hand. Blackouts are reported, not enforced: an admin may know better. */
export async function addDateOptionByHand(formData: FormData) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const t = await trip()
    const startDate = isoDate(txt(formData, 'startDate'))
    const endDate = isoDate(txt(formData, 'endDate'))
    if (!startDate || !endDate) throw new Error('Pick the first and last day of the trip.')
    const nights = daysInRange(startDate, endDate) - 1
    if (nights < 1) throw new Error('The last day must be after the first day.')
    if (nights > 14) throw new Error('That is more than two weeks. Check the dates.')
    const range = { startDate, endDate }
    await addDateOption(admin.id, t.id, range)
    all()
    const years = [...new Set([startDate, endDate].map((d) => Number(d.slice(0, 4))))]
    const touching = (await Promise.all(years.map(blackoutsFor))).flat().filter((b) => overlaps(range, b))
    const describe = (b: (typeof touching)[number]) => `${rangeLabel(b)}${b.note ? ` (${b.note})` : ''}`
    const ruledOut = touching.filter((b) => b.blocking)
    const noted = touching.filter((b) => !b.blocking)
    return [
      `Added ${rangeLabel(range)} (${nights} ${nights === 1 ? 'night' : 'nights'}). Nobody has answered it yet, so everyone is asked again.`,
      ruledOut.length ? `It touches a blackout: ${ruledOut.map(describe).join('; ')}.` : '',
      noted.length ? `Voters will see this note on it: ${noted.map(describe).join('; ')}.` : '',
      !String(t.year).startsWith(startDate.slice(0, 4)) ? `Check the year: it does not start in ${t.year}.` : '',
    ]
      .filter(Boolean)
      .join(' ')
  })
}

export async function removeDateOptionByHand(id: string) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const t = await trip()
    const gone = await removeDateOption(admin.id, t.id, id)
    all()
    return `Removed ${rangeLabel(gone)}${gone.answers ? `, with ${gone.answers} ${gone.answers === 1 ? 'answer' : 'answers'}` : ''}.`
  })
}

export async function importBlackouts(formData: FormData) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    let text = String(formData.get('text') ?? '')
    const file = formData.get('file')
    if (file instanceof File && file.size > 0) {
      if (file.size > 200_000) throw new Error('That file is too large')
      text += `\n${await file.text()}`
    }
    const t = await getActiveTrip()
    // A date typed without a year ("July 10-20") means the year being planned.
    const ranges = parseBlackouts(text, t?.year)
    if (!ranges.length) throw new Error('No dates found. Put one on each line, such as July 10-20, 7/10/2027 or 2027-07-10, then the reason.')
    await addBlackouts(admin.id, ranges)
    all()
    const list = ranges.map((r) => `${rangeLabel(r)}, ${r.startDate.slice(0, 4)}${r.note ? ` (${r.note})` : ''}`).join('; ')
    return [`Added ${list}.`, t ? await blackoutEffect(t, admin.id, ranges) : ''].filter(Boolean).join(' ')
  })
}

/** What newly added blackouts mean for the trip: a wrong year, and any current date options they touch. */
async function blackoutEffect(t: { id: string; year: number }, adminId: string, ranges: { startDate: string; endDate: string }[]): Promise<string> {
  const otherYear = ranges.filter((r) => ![r.startDate.slice(0, 4), r.endDate.slice(0, 4)].includes(String(t.year)))
  const allOtherYear = otherYear.length === ranges.length
  const wrongYear = !otherYear.length
    ? ''
    : allOtherYear
      ? `Check the year: ${ranges.length === 1 ? 'these dates are not' : 'none of these dates are'} in ${t.year}, so they will not affect Chuckfest ${t.year}.`
      : `Check the year: ${otherYear.length} of these are not in ${t.year} and will not affect Chuckfest ${t.year}.`
  const { options } = await getDatePoll(t.id, adminId)
  if (allOtherYear) return wrongYear
  if (!options.length) return [wrongYear, 'Windows that touch these dates will be left out when you generate date options.'].filter(Boolean).join(' ')
  const hit = options.filter((o) => ranges.some((r) => overlaps(o, r)))
  const effect = hit.length
    ? `${hit.length} of the ${options.length} date options in the poll ${hit.length === 1 ? 'touches' : 'touch'} these dates and ${hit.length === 1 ? 'is' : 'are'} still in it: ${hit.map((o) => rangeLabel(o)).join(', ')}. Remove ${hit.length === 1 ? 'it' : 'them'} in the Date options list.`
    : 'None of the date options in the poll touch these dates.'
  return [wrongYear, effect].filter(Boolean).join(' ')
}

/** Add one blackout picked on the calendar: a start date, an optional stop date and a reason. */
export async function addBlackout(formData: FormData) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const range = checkBlackout({ startDate: String(formData.get('startDate') ?? ''), endDate: txt(formData, 'endDate'), note: txt(formData, 'note') })
    // The form sends blocking=no for a date to note without ruling anything out.
    const blocking = formData.get('blocking') !== 'no'
    const yearly = formData.get('yearly') === 'yes'
    if (yearly && range.startDate.slice(0, 4) !== range.endDate.slice(0, 4)) throw new Error('A date that repeats every year must start and stop in the same year.')
    const existing = await listBlackouts()
    if (existing.some((b) => b.startDate === range.startDate && b.endDate === range.endDate && (b.note ?? '') === (range.note ?? ''))) {
      throw new Error(`${rangeLabel(range)} is already on the list.`)
    }
    await addBlackouts(admin.id, [{ ...range, blocking, yearly }])
    all()
    const days = daysInRange(range.startDate, range.endDate)
    const when = `${rangeLabel(range)}, ${yearly ? 'every year' : range.startDate.slice(0, 4)} (${days} ${days === 1 ? 'day' : 'days'})`
    if (!blocking) return `Noted ${when} as not a blocker. No date options are ruled out; voters see the note on any window that touches it.`
    const added = `Added ${when}.`
    const t = await getActiveTrip()
    return t ? `${added} ${await blackoutEffect(t, admin.id, [range])}` : added
  })
}

export async function repeatBlackout(id: string, yearly: boolean) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    await setBlackoutYearly(admin.id, id, yearly)
    all()
  })
}

/** Set, correct or clear the weekend of the World Cup final for the trip's year. */
export async function saveWorldCupFinal(formData: FormData) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const t = await trip()
    const startDate = isoDate(txt(formData, 'startDate'))
    const endDate = isoDate(txt(formData, 'endDate')) ?? startDate
    if (!startDate) {
      await setWorldCupFinal(admin.id, t.year, null)
      all()
      return 'Cleared. The Dates page shows a general World Cup warning until the weekend is set.'
    }
    const range = checkBlackout({ startDate, endDate })
    if (daysInRange(range.startDate, range.endDate) > 7) throw new Error('That is more than a week. Enter the weekend of the final.')
    await setWorldCupFinal(admin.id, t.year, { startDate: range.startDate, endDate: range.endDate })
    all()
    return `Set to ${rangeLabel(range)}, ${range.startDate.slice(0, 4)}. ${await blackoutEffect(t, admin.id, [range])}`
  })
}

export async function deleteBlackout(id: string) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    await removeBlackout(admin.id, id)
    all()
  })
}

export async function saveSiteChoice(formData: FormData) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const t = await trip()
    const siteId = txt(formData, 'siteId')
    const backups = formData.getAll('backupId').map(String).filter(Boolean)
    await chooseSite(admin.id, t.id, siteId, [...new Set(backups)])
    await refreshPermitWindows(admin.id, t.id)
    all()
  })
}

export async function invite(kind: PollKind, onlyMissing: boolean) {
  return attempt(async () => {
    await adminOrThrow()
    const summary = await sendPollInvites(kind, { onlyMissing })
    if (!summary.people) return 'Nobody to send to: everyone has answered.'
    return describeDelivery(summary)
  })
}

/** Ask everyone who has entered nothing for this trip to say whether they're going. */
export async function askIfGoing() {
  return attempt(async () => {
    await adminOrThrow()
    const summary = await sendGoingAsk()
    all()
    if (!summary.people) return 'Nobody to send to: everyone has entered something.'
    return describeDelivery(summary)
  })
}

/** Chase everyone who answered the date poll but never said whether they're going. */
export async function chaseIfGoing() {
  return attempt(async () => {
    await adminOrThrow()
    const summary = await sendGoingChase()
    all()
    if (!summary.people) return 'Nobody to send to: everyone who picked dates has said if they are going.'
    return describeDelivery(summary)
  })
}

/** Point everyone who has picked dates at the Sites page. */
export async function askAboutSites() {
  return attempt(async () => {
    await adminOrThrow()
    const summary = await sendSitesAsk()
    all()
    if (!summary.people) return 'Nobody to send to: nobody has picked dates yet.'
    return describeDelivery(summary)
  })
}

/** Tell everyone which window is the tentative one, and that this is the last chance to vote. */
export async function announceTentativeDates(dateOptionId: string) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const summary = await sendTentativeDates(admin.id, dateOptionId)
    all()
    return describeDelivery(summary)
  })
}

/**
 * Ask one member whether their No for a window is final. Each argument is "memberId:dateOptionId";
 * `also` is another member's No that is being asked about too, mentioned in the email.
 */
export async function askIfNoIsFinal(ask: string, also: string | null) {
  return attempt(async () => {
    await adminOrThrow()
    const parse = (v: string) => {
      const [memberId, dateOptionId] = v.split(':')
      if (!memberId || !dateOptionId) throw new Error('Choose who to ask.')
      return { memberId, dateOptionId }
    }
    const summary = await sendFirmNoAsk(parse(ask), also ? parse(also) : null)
    all()
    return describeDelivery(summary)
  })
}

/** Tell everyone that site selection is open. */
export async function kickOffSites() {
  return attempt(async () => {
    await adminOrThrow()
    const summary = await sendSitesKickoff()
    all()
    return describeDelivery(summary)
  })
}

/** Turn on or off this admin's copy of every email sent from the Admin pages. */
export async function copyMeOnEmails(on: boolean) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    await setEmailCopies(admin.id, on)
    await audit(admin.id, 'admin.email_copies', { on })
    all()
  })
}

/** Tell everyone a decision is locked in. */
export async function announce(kind: 'dates' | 'site' | 'permit') {
  return attempt(async () => {
    await adminOrThrow()
    const t = await trip()
    let detail = ''
    if (kind === 'dates') {
      if (!t.startDate || !t.endDate) throw new Error('Lock the dates first')
      detail = rangeLabel({ startDate: t.startDate, endDate: t.endDate })
    } else {
      const site = t.siteId ? await getSite(t.siteId) : null
      if (!site) throw new Error('Choose the site first')
      detail = site.name
    }
    const people = await listMembers()
    const stamp = new Date().toISOString().slice(0, 16)
    const results: SendResult[][] = []
    for (const m of people) {
      results.push(await deliver(m, decisionLocked(kind, t.year, detail, linkFor(m, '/')), `announce_${kind}`, `announce:${kind}:${t.id}:${m.id}:${stamp}`))
    }
    return describeDelivery(summarize(results))
  })
}

export async function saveLogistics(formData: FormData) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const t = await trip()
    const keys: (keyof TripLogistics)[] = ['trailhead', 'parking', 'shuttle', 'nightBefore', 'permitPickup', 'meetTime', 'notes']
    const logistics: TripLogistics = {}
    for (const k of keys) {
      const v = txt(formData, k)
      if (v) logistics[k] = v.slice(0, 1000)
    }
    await updateLogistics(admin.id, t.id, logistics)
    all()
  })
}

