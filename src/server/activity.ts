import 'server-only'
import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { attendance, auditLog, dateOptions, dateResponses, members, sites, siteVotes, type DateResponse } from '@/db/schema'
import { AUTOMATED } from '@/lib/device'
import { describeAction } from '@/lib/activity-text'
import { loadedOnArrival } from '@/lib/email-open'
import type { Trip } from './trips'

/** Marks entries made for an admin rather than by them at the screen. */
function onBehalf(note: unknown): string {
  if (typeof note !== 'string') return ''
  if (/automated check/i.test(note)) return ' (an automated check; nothing changed)'
  if (/browser (check|test)/i.test(note)) return ' (a test by Claude, undone straight away)'
  if (/from chat|for the admin/i.test(note)) return ' (done for you by Claude)'
  return ''
}

/**
 * A scripted check or test of the site, not something a person did: a sign-in from a scripted
 * browser, anything else done from one (marked `automated` when it is recorded), and entries
 * labelled as a check or a test. They stay in the log but are left off the Activity screen.
 */
function isScripted(row: { action: string; details: Record<string, unknown> }): boolean {
  if (row.details.automated === true) return true
  if (row.action === 'auth.sign_in' && row.details.device === AUTOMATED) return true
  return typeof row.details.note === 'string' && /automated check|browser (check|test)/i.test(row.details.note)
}

export type ActivityEntry = {
  id: string
  at: Date
  memberId: string | null
  who: string
  what: string
  /** A scripted check or test of the site, not a person. Hidden unless asked for. */
  automated: boolean
  /** Done for an admin from chat, or by a test, rather than by them at the screen. */
  onBehalf: boolean
}

/**
 * Everything an admin needs to see who is using the app: sign-ins, date answers,
 * site votes, attendance, and a log of what happened and when. People are listed most recently
 * active first, and the log newest first.
 *
 * Scripted checks and tests of the site are left out unless `includeChecks` is set.
 */
export async function getActivity(trip: Trip | null, opts: { includeChecks?: boolean; memberId?: string; limit?: number } = {}) {
  const [people, options, log] = await Promise.all([
    db.select().from(members).where(eq(members.isActive, true)).orderBy(asc(members.name)),
    trip ? db.select().from(dateOptions).where(eq(dateOptions.tripYearId, trip.id)).orderBy(asc(dateOptions.startDate)) : [],
    db.select().from(auditLog).orderBy(desc(auditLog.createdAt)).limit(2000),
  ])
  const [answers, votes, going, siteRows] = await Promise.all([
    options.length ? db.select().from(dateResponses).where(inArray(dateResponses.dateOptionId, options.map((o) => o.id))) : [],
    trip ? db.select().from(siteVotes).where(eq(siteVotes.tripYearId, trip.id)) : [],
    trip ? db.select().from(attendance).where(and(eq(attendance.tripYearId, trip.id))) : [],
    db.select({ id: sites.id, name: sites.name }).from(sites),
  ])
  const allMembers = await db.select({ id: members.id, name: members.name }).from(members)
  const memberName = (id: string) => allMembers.find((m) => m.id === id)?.name
  const siteName = (id: string) => siteRows.find((s) => s.id === id)?.name

  const entries: ActivityEntry[] = log.map((row) => ({
    id: row.id,
    at: row.createdAt,
    memberId: row.memberId,
    who: (row.memberId && memberName(row.memberId)) || 'Someone no longer on the roster',
    what: describeAction(row.action, row.details, { member: memberName, site: siteName }) + (onBehalf(row.details.note) || (row.details.automated === true && row.action !== 'auth.sign_in' ? ' (an automated test)' : '')),
    automated: isScripted(row),
    // Also true for an email's images loaded by the mail service on arrival: nobody did that.
    onBehalf: onBehalf(row.details.note) !== '' || (row.action === 'email.open' && loadedOnArrival(row.details.secondsAfterSend)),
  }))
  const signIns = log.filter((row) => row.action === 'auth.sign_in' && (opts.includeChecks || row.details.device !== AUTOMATED))

  const unsorted = people.map((m) => {
    const mine = signIns.filter((s) => s.memberId === m.id)
    // The newest thing this person did themselves: not a scripted check, and not something done for them.
    const latest = entries.find((e) => e.memberId === m.id && !e.automated && !e.onBehalf)
    const myAnswers = answers.filter((a) => a.memberId === m.id)
    const myVotes = votes.filter((v) => v.memberId === m.id)
    return {
      id: m.id,
      name: m.name,
      role: m.role,
      signIns: mine.length,
      lastSignIn: mine[0]?.createdAt ?? null,
      lastDevice: typeof mine[0]?.details.device === 'string' ? mine[0].details.device : null,
      answers: Object.fromEntries(myAnswers.map((a) => [a.dateOptionId, a.status])) as Record<string, DateResponse>,
      answered: myAnswers.length,
      lastAnswer: myAnswers.reduce<Date | null>((newest, a) => (!newest || a.updatedAt > newest ? a.updatedAt : newest), null),
      lastActive: latest ? { at: latest.at, what: latest.what } : null,
      votes: myVotes.map((v) => siteName(v.siteId) ?? 'A site that was removed').sort(),
      going: going.find((g) => g.memberId === m.id)?.status ?? null,
      hasEmergencyContact: Boolean(m.emergencyContactName && (m.emergencyContactPhone || m.emergencyContactEmail)),
      hasPhone: Boolean(m.phone),
    }
  })
  // Most recently active first; people who have done nothing yet follow, by name.
  const summary = [...unsorted].sort((a, b) => (b.lastActive?.at.getTime() ?? 0) - (a.lastActive?.at.getTime() ?? 0) || a.name.localeCompare(b.name))

  const ranking = [...new Set(votes.map((v) => v.siteId))]
    .map((id) => ({
      siteId: id,
      name: siteName(id) ?? 'A site that was removed',
      voters: votes
        .filter((v) => v.siteId === id)
        .map((v) => memberName(v.memberId) ?? '?')
        .sort(),
    }))
    .sort((a, b) => b.voters.length - a.voters.length || a.name.localeCompare(b.name))

  const tally = options.map((o) => {
    const rs = answers.filter((a) => a.dateOptionId === o.id)
    return { ...o, yes: rs.filter((r) => r.status === 'yes').length, maybe: rs.filter((r) => r.status === 'maybe').length, no: rs.filter((r) => r.status === 'no').length }
  })

  const shown = entries.filter((e) => (opts.includeChecks || !e.automated) && (!opts.memberId || e.memberId === opts.memberId))
  return {
    people: summary,
    options: tally,
    ranking,
    entries: shown.slice(0, opts.limit ?? 200),
    totalEntries: shown.length,
    hiddenChecks: opts.includeChecks ? 0 : entries.filter((e) => e.automated && (!opts.memberId || e.memberId === opts.memberId)).length,
    counts: {
      members: summary.length,
      signedIn: summary.filter((p) => p.signIns > 0).length,
      answeredAll: options.length ? summary.filter((p) => p.answered >= options.length).length : 0,
      answeredSome: summary.filter((p) => p.answered > 0 && p.answered < options.length).length,
      voted: summary.filter((p) => p.votes.length > 0).length,
      saidGoing: summary.filter((p) => p.going).length,
    },
  }
}
