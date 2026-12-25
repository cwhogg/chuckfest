import 'server-only'
import { and, eq, gt, inArray, like, sql } from 'drizzle-orm'
import { db } from '@/db'
import { attendance, dateOptions, dateResponses, lotteryEntries, members, notifications, permitAttempts, settings, siteVotes, sites } from '@/db/schema'
import { addDays, alarmLabel, pacificInstant, permitAlarms } from '@/lib/permits'
import {
  adminCopy,
  emergencyTripPlan,
  firmNoAsk,
  goingAsk,
  goingChase,
  sitesAsk,
  sitesKickoff,
  tentativeDates,
  lotteryReminder,
  permitAlarm,
  pollInvite,
  pollNudge,
  preTripBriefing,
  type Message,
  type PollKind,
} from '@/emails/messages'
import { MAX_ATTEMPTS, sendEmail, sendSms, type SendResult } from './notify'
import { emailLinkPath } from './links'
import { sendPush } from './push'
import { alarmRecipients, upcomingWindows } from './permits'
import { getActiveTrip, getTentativeDates, setTentativeDates } from './trips'
import { listSites } from './sites'
import { siteOrigin } from '@/lib/site-url'
import { shortName } from '@/lib/names'

type Member = typeof members.$inferSelect

export function appUrl(path = '/') {
  return new URL(path, siteOrigin()).toString()
}

/** A one-tap link for an email: signs the member in and lands on `next`. Expires after a week. */
export function linkFor(member: Pick<Member, 'id'>, next: string) {
  return appUrl(emailLinkPath(member.id, next))
}

/** Deliver a message to a member on every channel they've opted into: email, text, and notifications on their devices. */
export async function deliver(member: Member, msg: Message, kind: string, dedupeKey: string): Promise<SendResult[]> {
  const results: SendResult[] = []
  if (member.notifyEmail) {
    results.push(await sendEmail({ kind, dedupeKey, memberId: member.id, to: member.email, subject: msg.subject, html: msg.html, text: msg.text, trackOpen: true }))
  }
  if (member.notifySms && member.phone) {
    results.push(await sendSms({ kind, dedupeKey, memberId: member.id, to: member.phone, body: msg.sms }))
  }
  // Notifications go to every device the member has turned them on for, whatever their email setting.
  const pushed = msg.push ? await sendPush({ kind, dedupeKey, memberId: member.id, ...msg.push }) : null
  if (pushed) results.push(pushed)
  return results
}

export type DeliverySummary = { people: number; reached: number; failed: number; notSent: number; /** Copies sent to admins who asked for one. */ copies?: number }

/** One entry per person: reached on any channel, failed on every channel tried, or nothing sent. */
export function summarize(perPerson: SendResult[][]): DeliverySummary {
  const summary: DeliverySummary = { people: perPerson.length, reached: 0, failed: 0, notSent: 0 }
  for (const results of perPerson) {
    if (results.some((r) => r.status === 'sent')) summary.reached++
    else if (results.some((r) => r.status === 'failed')) summary.failed++
    else summary.notSent++
  }
  return summary
}

/** "Sent to 11 of 12 members. 1 failed: see Admin → Messages." */
export function describeDelivery(s: DeliverySummary): string {
  const parts = [`Sent to ${s.reached} of ${s.people} ${s.people === 1 ? 'member' : 'members'}.`]
  if (s.failed) parts.push(`${s.failed} failed: see Admin → Messages for the reason.`)
  if (s.notSent) parts.push(`${s.notSent} not sent (notifications off, sending switched off, or already sent this minute).`)
  if (s.copies) parts.push(`A copy went to ${s.copies} ${s.copies === 1 ? 'admin' : 'admins'}.`)
  return parts.join(' ')
}

const activeMembers = () => db.select().from(members).where(eq(members.isActive, true))

// --- Copies for admins -------------------------------------------------------
// An admin can ask for a copy of every email sent from the Admin pages, to see exactly what
// members received. The list of who asked lives in the settings table.
const COPIES_KEY = 'admin.emailCopies'

async function copyList(): Promise<string[]> {
  const [row] = await db.select().from(settings).where(eq(settings.key, COPIES_KEY))
  return Array.isArray(row?.value) ? (row.value as unknown[]).filter((v): v is string => typeof v === 'string') : []
}

export async function wantsEmailCopies(memberId: string): Promise<boolean> {
  return (await copyList()).includes(memberId)
}

export async function setEmailCopies(memberId: string, on: boolean) {
  const others = (await copyList()).filter((id) => id !== memberId)
  const value = on ? [...others, memberId] : others
  await db.insert(settings).values({ key: COPIES_KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } })
}

/** Active admins who asked for copies and are not already getting this email themselves. */
async function copyAdmins(alreadyGetting: { id: string }[]): Promise<Member[]> {
  const asked = await copyList()
  if (!asked.length) return []
  const admins = (await activeMembers()).filter((m) => m.role === 'admin' && asked.includes(m.id))
  return admins.filter((a) => !alreadyGetting.some((t) => t.id === a.id))
}

const nameList = (people: { name: string }[]) => people.map((p) => p.name).sort().join(', ')

/** Members who still owe an answer: for dates, anyone who has not answered every window. */
async function nonResponders(kind: PollKind, tripId: string): Promise<Member[]> {
  const everyone = await activeMembers()
  let answered: string[] = []
  if (kind === 'dates') {
    const opts = await db.select({ id: dateOptions.id }).from(dateOptions).where(eq(dateOptions.tripYearId, tripId))
    if (opts.length) {
      const rows = await db
        .select({ m: dateResponses.memberId, n: sql<number>`count(*)::int` })
        .from(dateResponses)
        .where(inArray(dateResponses.dateOptionId, opts.map((o) => o.id)))
        .groupBy(dateResponses.memberId)
      answered = rows.filter((r) => r.n >= opts.length).map((r) => r.m)
    }
  } else if (kind === 'sites') {
    answered = (await db.selectDistinct({ m: siteVotes.memberId }).from(siteVotes).where(eq(siteVotes.tripYearId, tripId))).map((r) => r.m)
  } else {
    answered = (await db.select({ m: attendance.memberId }).from(attendance).where(eq(attendance.tripYearId, tripId))).map((r) => r.m)
  }
  return everyone.filter((m) => !answered.includes(m.id))
}

const POLL_PATH: Record<PollKind, string> = { dates: '/dates', sites: '/sites', attendance: '/trip' }

/** Admin action: invite everyone (or only non-responders) to a poll. */
export async function sendPollInvites(kind: PollKind, opts: { onlyMissing?: boolean } = {}): Promise<DeliverySummary> {
  const trip = await getActiveTrip()
  if (!trip) throw new Error('No active trip')
  const deadline = { dates: trip.datePollDeadline, sites: trip.sitePollDeadline, attendance: trip.attendanceDeadline }[kind]
  const targets = opts.onlyMissing ? await nonResponders(kind, trip.id) : await activeMembers()
  const stamp = new Date().toISOString().slice(0, 16) // allow a re-send later, block double clicks
  const results: SendResult[][] = []
  // Anyone who was sent this invitation in the last day is getting a second one in their inbox.
  const recent = await db
    .select({ memberId: notifications.memberId })
    .from(notifications)
    .where(and(eq(notifications.kind, `invite_${kind}`), eq(notifications.channel, 'email'), eq(notifications.status, 'sent'), gt(notifications.createdAt, new Date(Date.now() - 24 * HOUR))))
  const alreadySent = new Set(recent.map((r) => r.memberId))
  for (const m of targets) {
    // The date invitation opens the landing page first (see /hello); the others go straight to their poll.
    const msg = pollInvite(kind, trip.year, deadline, linkFor(m, kind === 'dates' ? '/hello' : POLL_PATH[kind]), { replacesEarlier: alreadySent.has(m.id) })
    results.push(await deliver(m, msg, `invite_${kind}`, `invite:${kind}:${trip.id}:${m.id}:${stamp}`))
  }
  const copies = await sendCopies(targets, `invite_${kind}`, `invite:${kind}:${trip.id}`, stamp, (admin) =>
    pollInvite(kind, trip.year, deadline, linkFor(admin, kind === 'dates' ? '/hello' : POLL_PATH[kind]), { replacesEarlier: targets.some((t) => alreadySent.has(t.id)) }),
  )
  return { ...summarize(results), copies }
}

/**
 * Admins who asked for copies get the same email, built with their own sign-in link, unless
 * they are among the recipients already. Returns how many copies went out.
 */
async function sendCopies(targets: Member[], kind: string, key: string, stamp: string, messageFor: (admin: Member) => Message): Promise<number> {
  if (!targets.length) return 0
  let copies = 0
  for (const admin of await copyAdmins(targets)) {
    const copy = adminCopy(messageFor(admin), `Admin copy. This email was just sent to ${targets.length} ${targets.length === 1 ? 'member' : 'members'}: ${nameList(targets)}. The button in this copy is your own sign-in link.`)
    const sent = await sendEmail({ kind: `copy_${kind}`, dedupeKey: `copy:${key}:${admin.id}:${stamp}`, memberId: admin.id, to: admin.email, subject: copy.subject, html: copy.html, text: copy.text })
    if (sent.status === 'sent') copies++
  }
  return copies
}

/** Who has answered at least one date, and who has answered "Are you going?", for a trip. */
async function heardFrom(tripId: string) {
  const opts = await db.select({ id: dateOptions.id }).from(dateOptions).where(eq(dateOptions.tripYearId, tripId))
  const dated = opts.length
    ? await db.selectDistinct({ m: dateResponses.memberId }).from(dateResponses).where(inArray(dateResponses.dateOptionId, opts.map((o) => o.id)))
    : []
  const going = await db.select({ m: attendance.memberId }).from(attendance).where(eq(attendance.tripYearId, tripId))
  return { dated: new Set(dated.map((r) => r.m)), going: new Set(going.map((r) => r.m)) }
}

const byName = (a: Member, b: Member) => a.name.localeCompare(b.name)

/**
 * Active members who have entered nothing for this trip: no answer on any date and no answer
 * to "Are you going?". Worked out when called, so someone who answers a minute before the
 * email goes out is left alone.
 */
export async function silentMembers(tripId: string): Promise<Member[]> {
  const [everyone, heard] = [await activeMembers(), await heardFrom(tripId)]
  return everyone.filter((m) => !heard.dated.has(m.id) && !heard.going.has(m.id)).sort(byName)
}

/** Active members who answered at least one date but have not answered "Are you going?". */
export async function datedButUndecided(tripId: string): Promise<Member[]> {
  const [everyone, heard] = [await activeMembers(), await heardFrom(tripId)]
  return everyone.filter((m) => heard.dated.has(m.id) && !heard.going.has(m.id)).sort(byName)
}

/** Active members who have answered at least one date, whatever they said about going. */
export async function datedMembers(tripId: string): Promise<Member[]> {
  const [everyone, heard] = [await activeMembers(), await heardFrom(tripId)]
  return everyone.filter((m) => heard.dated.has(m.id)).sort(byName)
}

/** Send one email to each of a group, each with their own sign-in link to `next` (Home unless given), plus copies for admins who asked. */
async function sendToGroup(tripId: string, targets: Member[], kind: string, messageFor: (link: string, member: Member) => Message, next = '/'): Promise<DeliverySummary> {
  const stamp = new Date().toISOString().slice(0, 16) // allow a re-send later, block double clicks
  const key = `${kind}:${tripId}`
  const results: SendResult[][] = []
  for (const m of targets) results.push(await deliver(m, messageFor(linkFor(m, next), m), kind, `${key}:${m.id}:${stamp}`))
  const copies = await sendCopies(targets, kind, key, stamp, (admin) => messageFor(linkFor(admin, next), admin))
  return { ...summarize(results), copies }
}

/** Admin action: ask everyone who has entered nothing to say whether they're going. */
export async function sendGoingAsk(): Promise<DeliverySummary> {
  const trip = await getActiveTrip()
  if (!trip) throw new Error('No active trip')
  return sendToGroup(trip.id, await silentMembers(trip.id), 'ask_going', (link) => goingAsk(trip.year, trip.datePollDeadline, link))
}

/** Admin action: chase everyone who answered dates but never said whether they're going. */
export async function sendGoingChase(): Promise<DeliverySummary> {
  const trip = await getActiveTrip()
  if (!trip) throw new Error('No active trip')
  return sendToGroup(trip.id, await datedButUndecided(trip.id), 'chase_going', (link) => goingChase(trip.year, link))
}

/** Admin action: point everyone who has picked dates at the Sites page, to vote and suggest sites. */
export async function sendSitesAsk(): Promise<DeliverySummary> {
  const trip = await getActiveTrip()
  if (!trip) throw new Error('No active trip')
  if (trip.siteId) throw new Error('The site has already been chosen, so voting is closed.')
  return sendToGroup(trip.id, await datedMembers(trip.id), 'ask_sites', (link) => sitesAsk(trip.year, trip.maxSiteVotes, link), '/sites')
}

/** Today's date in California, as YYYY-MM-DD: deadlines are days there. */
const todayPacific = (now: Date) => now.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })

/**
 * Admin action: tell everyone which window is the tentative one and that this is the last chance
 * to vote. Each member's email says what they answered for that window. The window is remembered,
 * so the Dates page can mark it and the site kickoff can name it.
 */
export async function sendTentativeDates(actorId: string, dateOptionId: string, now = new Date()): Promise<DeliverySummary> {
  const trip = await getActiveTrip()
  if (!trip) throw new Error('No active trip')
  if (trip.startDate) throw new Error('The dates are already locked, so there is nothing left to vote on.')
  const option = await setTentativeDates(actorId, trip.id, dateOptionId)
  const answers = await db.select({ memberId: dateResponses.memberId, status: dateResponses.status }).from(dateResponses).where(eq(dateResponses.dateOptionId, option.id))
  const mine = new Map(answers.map((a) => [a.memberId, a.status]))
  // A deadline that has already passed is left out, so the email never names a day that is gone.
  const deadline = trip.datePollDeadline && trip.datePollDeadline >= todayPacific(now) ? trip.datePollDeadline : null
  return sendToGroup(
    trip.id,
    (await activeMembers()).sort(byName),
    'tentative_dates',
    (link, m) => tentativeDates({ year: trip.year, dates: option, deadline, mine: mine.get(m.id) ?? null, url: link }),
    '/dates',
  )
}

/** A member's No for one window of a trip, or an error saying why there is nothing to ask about. */
async function noAnswer(tripId: string, everyone: Member[], memberId: string, dateOptionId: string) {
  const member = everyone.find((m) => m.id === memberId)
  if (!member) throw new Error('That member is no longer active.')
  const [option] = await db.select().from(dateOptions).where(and(eq(dateOptions.id, dateOptionId), eq(dateOptions.tripYearId, tripId)))
  if (!option) throw new Error('Those dates are no longer in the poll.')
  const [answer] = await db.select({ status: dateResponses.status }).from(dateResponses).where(and(eq(dateResponses.memberId, memberId), eq(dateResponses.dateOptionId, dateOptionId)))
  if (answer?.status !== 'no') throw new Error(`Nothing was sent: ${member.name} no longer has a No for those dates. Reload the page.`)
  return { member, option }
}

/**
 * Admin action: ask one member whether their No for a window is final, with thanks for answering.
 * `also` is another member's No for a different window that is being asked about too; the email
 * says so. Both are checked against the poll as it is now, so a changed answer stops the send.
 */
export async function sendFirmNoAsk(ask: { memberId: string; dateOptionId: string }, also: { memberId: string; dateOptionId: string } | null = null): Promise<DeliverySummary> {
  const trip = await getActiveTrip()
  if (!trip) throw new Error('No active trip')
  if (trip.startDate) throw new Error('The dates are already locked.')
  const everyone = await activeMembers()
  const { member, option } = await noAnswer(trip.id, everyone, ask.memberId, ask.dateOptionId)
  if (also && also.memberId === ask.memberId) throw new Error('Choose a different person to mention.')
  const other = also ? await noAnswer(trip.id, everyone, also.memberId, also.dateOptionId) : null
  // The "core" group is everyone who has answered the poll: the people the week is being chosen among.
  const { dated } = await heardFrom(trip.id)
  const core = everyone.filter((m) => dated.has(m.id)).length
  const names = everyone.map((m) => m.name)
  const alsoAsking = other ? { name: shortName(other.member.name, names), dates: other.option } : null
  return sendToGroup(trip.id, [member], 'ask_firm_no', (link) => firmNoAsk({ year: trip.year, dates: option, core, alsoAsking, url: link }), '/dates')
}

/** Admin action: tell everyone that site selection is open and how the voting works. */
export async function sendSitesKickoff(now = new Date()): Promise<DeliverySummary> {
  const trip = await getActiveTrip()
  if (!trip) throw new Error('No active trip')
  if (trip.siteId) throw new Error('The site has already been chosen, so voting is closed.')
  const [siteList, tentative] = await Promise.all([listSites(), getTentativeDates(trip.id)])
  if (!siteList.length) throw new Error('There are no sites to vote on yet.')
  const dates =
    trip.startDate && trip.endDate
      ? { startDate: trip.startDate, endDate: trip.endDate, tentative: false }
      : tentative
        ? { startDate: tentative.startDate, endDate: tentative.endDate, tentative: true }
        : null
  const deadline = trip.sitePollDeadline && trip.sitePollDeadline >= todayPacific(now) ? trip.sitePollDeadline : null
  return sendToGroup(
    trip.id,
    (await activeMembers()).sort(byName),
    'kickoff_sites',
    (link) => sitesKickoff({ year: trip.year, siteCount: siteList.length, maxVotes: trip.maxSiteVotes, deadline, dates, url: link }),
    '/sites',
  )
}

const HOUR = 3_600_000
/** True when `now` is within `hours` after `at`. Used for reminders that are not worth sending very late. */
const due = (at: Date, now: Date, hours = 12) => now >= at && now.getTime() - at.getTime() < hours * HOUR

/**
 * Email log rows under a key prefix that need no more work: delivered, in flight, or out
 * of attempts. Lets a run skip people it has already handled with one query.
 */
async function settledKeys(prefix: string): Promise<Set<string>> {
  const rows = await db
    .select({ key: notifications.dedupeKey, status: notifications.status, attempts: notifications.attempts })
    .from(notifications)
    .where(and(like(notifications.dedupeKey, `${prefix}%`), eq(notifications.channel, 'email')))
  return new Set(rows.filter((r) => r.status !== 'failed' || r.attempts >= MAX_ATTEMPTS).map((r) => r.key))
}

export async function runScheduledJobs(now = new Date()) {
  const log: string[] = []
  /** One part failing must not stop the others: a bad permit window should not cancel emergency trip plans. */
  const section = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn()
    } catch (err) {
      console.error(`Scheduled job section "${name}" failed`, err)
      log.push(`${name} FAILED: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // 1. Permit alarms: 3 days, 1 day and 15 minutes before each window opens. If a run was
  //    missed, the alarm still goes out late; when several are overdue only the latest is sent.
  await section('permit alarms', async () => {
    for (const { window, site } of await upcomingWindows(now)) {
      const overdue = permitAlarms(window.opensAt, new Date(0)).filter((a) => now >= a.at)
      const alarm = overdue.at(-1)
      if (!alarm) continue
      const settled = await settledKeys(`permit:${window.id}:${alarm.minutesBefore}:`)
      const recipients = (await alarmRecipients(window.id)).filter((m) => !settled.has(`permit:${window.id}:${alarm.minutesBefore}:${m.id}`))
      if (!recipients.length) continue
      const slots = await db
        .select({ memberId: permitAttempts.memberId, priority: permitAttempts.priority })
        .from(permitAttempts)
        .where(eq(permitAttempts.windowId, window.id))
      for (const m of recipients) {
        const slot = slots.find((s) => s.memberId === m.id)
        const msg = permitAlarm({
          siteName: site.name,
          opensAt: window.opensAt,
          whenLabel: alarmLabel(alarm.minutesBefore),
          entryPoint: site.permitEntryPoint,
          permitUrl: site.permitUrl,
          slot: slot ? `attempt #${slot.priority}` : null,
          planUrl: linkFor(m, '/permits'),
        })
        await deliver(m, msg, 'permit_alarm', `permit:${window.id}:${alarm.minutesBefore}:${m.id}`)
      }
      log.push(`permit alarm ${site.name} -${alarm.minutesBefore}m → ${recipients.length}`)
    }
  })

  const trip = await getActiveTrip()
  if (!trip) return log

  // 2. Poll nudges at 9:00 Pacific, 3 days and 1 day before each deadline, while the question is still open.
  await section('poll reminders', async () => {
    const polls: [PollKind, string | null, boolean][] = [
      ['dates', trip.datePollDeadline, trip.stage === 'dates' && !trip.startDate],
      ['sites', trip.sitePollDeadline, trip.stage === 'site' && !trip.siteId],
      ['attendance', trip.attendanceDeadline, ['permits', 'group'].includes(trip.stage)],
    ]
    for (const [kind, deadline, open] of polls) {
      if (!deadline || !open) continue
      for (const daysBefore of [3, 1]) {
        if (!due(pacificInstant(addDays(deadline, -daysBefore), '09:00'), now)) continue
        const prefix = `nudge:${kind}:${trip.id}:${daysBefore}:`
        const settled = await settledKeys(prefix)
        const missing = (await nonResponders(kind, trip.id)).filter((m) => !settled.has(`${prefix}${m.id}`))
        if (!missing.length) continue
        for (const m of missing) {
          const msg = pollNudge(kind, trip.year, deadline, linkFor(m, POLL_PATH[kind]))
          await deliver(m, msg, `nudge_${kind}`, `${prefix}${m.id}`)
        }
        log.push(`nudge ${kind} -${daysBefore}d → ${missing.length}`)
      }
    }
  })

  // 3. Lottery reminders to admins, 3 days and 1 day before a lottery closes.
  await section('lottery reminders', async () => {
    const admins = (await activeMembers()).filter((m) => m.role === 'admin')
    const lotteries = await db.select().from(lotteryEntries).where(eq(lotteryEntries.tripYearId, trip.id))
    for (const l of lotteries) {
      if (!l.closesOn || l.result === 'won' || l.result === 'lost') continue
      for (const daysBefore of [3, 1]) {
        if (!due(pacificInstant(addDays(l.closesOn, -daysBefore), '09:00'), now)) continue
        const settled = await settledKeys(`lottery:${l.id}:${daysBefore}:`)
        const todo = admins.filter((m) => !settled.has(`lottery:${l.id}:${daysBefore}:${m.id}`))
        if (!todo.length) continue
        for (const m of todo) {
          const msg = lotteryReminder(l.lotteryName, l.closesOn, linkFor(m, '/permits'))
          await deliver(m, msg, 'lottery_reminder', `lottery:${l.id}:${daysBefore}:${m.id}`)
        }
        log.push(`lottery ${l.lotteryName} -${daysBefore}d`)
      }
    }
  })

  // 4. Pre-trip briefing (7 days out) and emergency trip plans (day before).
  await section('trip briefing and emergency plans', async () => {
    if (!trip.startDate || !trip.endDate || !trip.siteId) return
    const [site] = await db.select().from(sites).where(eq(sites.id, trip.siteId))
    if (!site) return
    const going = await db
      .select({ m: members })
      .from(attendance)
      .innerJoin(members, eq(members.id, attendance.memberId))
      .where(and(eq(attendance.tripYearId, trip.id), eq(attendance.status, 'in'), eq(members.isActive, true)))
    const dates = { startDate: trip.startDate, endDate: trip.endDate }

    if (due(pacificInstant(addDays(trip.startDate, -7), '09:00'), now, 24)) {
      const settled = await settledKeys(`pretrip:${trip.id}:`)
      const todo = going.filter(({ m }) => !settled.has(`pretrip:${trip.id}:${m.id}`))
      for (const { m } of todo) {
        const msg = preTripBriefing(trip.year, site.name, dates, linkFor(m, '/trip'))
        await deliver(m, msg, 'pre_trip', `pretrip:${trip.id}:${m.id}`)
      }
      if (todo.length) log.push(`pre-trip briefing → ${todo.length}`)
    }

    // Safety message: goes out from noon the day before, and late if need be, until the end of the first day.
    const plansFrom = pacificInstant(addDays(trip.startDate, -1), '12:00')
    const plansUntil = pacificInstant(addDays(trip.startDate, 1), '00:00')
    if (now >= plansFrom && now < plansUntil) {
      const settled = await settledKeys(`tripplan:${trip.id}:`)
      const todo = going.filter(({ m }) => m.emergencyContactEmail && !settled.has(`tripplan:${trip.id}:${m.id}`))
      const names = going.map((g) => g.m.name)
      for (const { m } of todo) {
        const plan = emergencyTripPlan({
          memberName: m.name,
          contactName: m.emergencyContactName,
          siteName: site.name,
          area: site.area,
          dates,
          trailhead: trip.logistics.trailhead ?? site.permitEntryPoint,
          groupNames: names,
        })
        await sendEmail({ kind: 'trip_plan', dedupeKey: `tripplan:${trip.id}:${m.id}`, memberId: m.id, to: m.emergencyContactEmail!, ...plan })
      }
      if (todo.length) log.push(`emergency trip plans → ${todo.length}`)
    }
  })

  return log
}
