import 'server-only'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import { attendance, dateOptions, dateResponses, permitAttempts, permitWindows, sites, siteVotes, type TripStage } from '@/db/schema'
import { blackoutsFor, getDatePoll, type Trip } from './trips'
import { overlaps } from '@/lib/dates'

export type Todo = { key: string; label: string; href: string; due?: string | null }

export async function getTodos(trip: Trip, memberId: string): Promise<Todo[]> {
  const todos: Todo[] = []

  if (trip.stage === 'dates' && !trip.startDate) {
    const opts = await db.select({ id: dateOptions.id }).from(dateOptions).where(eq(dateOptions.tripYearId, trip.id))
    if (opts.length) {
      const [{ n }] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(dateResponses)
        .where(and(eq(dateResponses.memberId, memberId), inArray(dateResponses.dateOptionId, opts.map((o) => o.id))))
      if (n < opts.length) {
        todos.push({
          key: 'dates',
          label: n === 0 ? 'Mark which dates work for you' : `Answer the last ${opts.length - n} date options`,
          href: '/dates',
          due: trip.datePollDeadline,
        })
      }
    }
  }

  if (trip.stage === 'site' && !trip.siteId) {
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(siteVotes)
      .where(and(eq(siteVotes.tripYearId, trip.id), eq(siteVotes.memberId, memberId)))
    if (n < trip.maxSiteVotes) {
      todos.push({
        key: 'sites',
        label: n === 0 ? `Vote for up to ${trip.maxSiteVotes} sites` : `You have ${trip.maxSiteVotes - n} site votes left`,
        href: '/sites',
        due: trip.sitePollDeadline,
      })
    }
  }

  if (['permits', 'group', 'trip'].includes(trip.stage)) {
    const [row] = await db
      .select({ status: attendance.status })
      .from(attendance)
      .where(and(eq(attendance.tripYearId, trip.id), eq(attendance.memberId, memberId)))
    if (!row) todos.push({ key: 'attendance', label: "Tell the group if you're in", href: '/trip', due: trip.attendanceDeadline })
  }

  const slots = await db
    .select({ siteName: sites.name, opensAt: permitWindows.opensAt })
    .from(permitAttempts)
    .innerJoin(permitWindows, eq(permitWindows.id, permitAttempts.windowId))
    .innerJoin(sites, eq(sites.id, permitWindows.siteId))
    .where(and(eq(permitAttempts.memberId, memberId), eq(permitAttempts.outcome, 'pending'), eq(permitWindows.tripYearId, trip.id)))
  for (const s of slots) {
    if (s.opensAt > new Date()) {
      todos.push({ key: `slot-${s.siteName}`, label: `You have a permit-day slot for ${s.siteName}`, href: '/permits' })
    }
  }

  return todos
}

/**
 * The date poll as Home should present it. Null unless the poll is open: the trip is at
 * "Pick dates", no dates are locked and there are options to answer. `answered < total`
 * means this member still has dates to pick, which is the one thing Home asks of them.
 */
export async function getDatePrompt(trip: Trip, memberId: string) {
  if (trip.stage !== 'dates' || trip.startDate) return null
  const [poll, blackouts] = await Promise.all([getDatePoll(trip.id, memberId), blackoutsFor(trip.year)])
  if (!poll.options.length) return null
  const notes = blackouts.filter((b) => !b.blocking)
  const blockers = blackouts.filter((b) => b.blocking)
  const options = poll.options.map((o) => ({
    id: o.id,
    startDate: o.startDate,
    endDate: o.endDate,
    yes: o.yes,
    maybe: o.maybe,
    mine: o.mine,
    myNote: o.myNote,
    notes: notes.filter((b) => overlaps(o, b)).map((b) => ({ startDate: b.startDate, endDate: b.endDate, note: b.note })),
    // An option an admin added by hand can touch a date to avoid; voters are told which.
    conflicts: blockers.filter((b) => overlaps(o, b)).map((b) => ({ startDate: b.startDate, endDate: b.endDate, note: b.note })),
  }))
  const answered = options.filter((o) => o.mine).length
  return { options, answered, total: options.length, done: answered >= options.length, deadline: trip.datePollDeadline, top: poll.ranked.find((r) => r.yes + r.maybe > 0) ?? null }
}

export const STAGE_LABELS: Record<TripStage, string> = {
  kickoff: 'Kickoff',
  dates: 'Pick dates',
  site: 'Pick site',
  permits: 'Get permits',
  group: 'Confirm group',
  trip: 'Trip',
  archive: 'Archive',
}
