import 'server-only'
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm'
import { db } from '@/db'
import {
  attendance,
  auditLog,
  blackoutDates,
  dateOptions,
  dateResponses,
  members,
  pastTripAttendees,
  pastTrips,
  settings,
  sites,
  siteDownvotes,
  siteVotes,
  tripBackupSites,
  tripYears,
  TRIP_STAGES,
  type DateResponse,
  type TripStage,
  type TripLogistics,
} from '@/db/schema'
import { headers } from 'next/headers'
import { AUTOMATED, deviceLabel } from '@/lib/device'
import { generateWindows, rankWindows } from '@/lib/dates'
import { inYear } from '@/lib/blackouts'
import { KNOWN_FINALS, WORLD_CUP_NOTE, isWorldCupYear, worldCupSettingKey, type FinalWeekend } from '@/lib/world-cup'

export type Trip = typeof tripYears.$inferSelect

export async function audit(memberId: string | null, action: string, details: Record<string, unknown> = {}) {
  await db.insert(auditLog).values({ memberId, action, details: (await fromScript()) ? { ...details, automated: true } : details })
}

/**
 * True when the request came from a scripted browser (a test of the site) rather than a person.
 * Such entries are still recorded, marked `automated`; the Activity screen leaves them out
 * unless asked to show them.
 */
async function fromScript(): Promise<boolean> {
  try {
    return deviceLabel((await headers()).get('user-agent')) === AUTOMATED
  } catch {
    // Not in a request (a scheduled job, a script, a unit test): nothing to go on.
    return false
  }
}

/** The trip being planned: the latest year that isn't archived, else the latest year. */
export async function getActiveTrip(): Promise<Trip | null> {
  const [open] = await db
    .select()
    .from(tripYears)
    .where(ne(tripYears.stage, 'archive'))
    .orderBy(desc(tripYears.year))
    .limit(1)
  if (open) return open
  const [latest] = await db.select().from(tripYears).orderBy(desc(tripYears.year)).limit(1)
  return latest ?? null
}

export async function getTrip(id: string): Promise<Trip | null> {
  const [trip] = await db.select().from(tripYears).where(eq(tripYears.id, id))
  return trip ?? null
}

export async function createTrip(actorId: string, year: number): Promise<Trip> {
  const [trip] = await db.insert(tripYears).values({ year }).returning()
  await audit(actorId, 'trip.create', { year })
  return trip
}

export async function setStage(actorId: string, tripId: string, stage: TripStage) {
  if (!TRIP_STAGES.includes(stage)) throw new Error('Unknown stage')
  await db.update(tripYears).set({ stage }).where(eq(tripYears.id, tripId))
  await audit(actorId, 'trip.stage', { tripId, stage })
}

export async function updateTripSettings(
  actorId: string,
  tripId: string,
  patch: Partial<Pick<Trip, 'datePollDeadline' | 'sitePollDeadline' | 'attendanceDeadline' | 'maxSiteVotes'>>,
) {
  await db.update(tripYears).set(patch).where(eq(tripYears.id, tripId))
  await audit(actorId, 'trip.settings', { tripId, ...patch })
}

export async function updateLogistics(actorId: string, tripId: string, logistics: TripLogistics) {
  await db.update(tripYears).set({ logistics }).where(eq(tripYears.id, tripId))
  await audit(actorId, 'trip.logistics', { tripId })
}

// ---------------------------------------------------------------------------
// Blackout dates
// ---------------------------------------------------------------------------

/** Every date to avoid, as stored. For the dates that apply to one trip, use `blackoutsFor`. */
export async function listBlackouts() {
  return db.select().from(blackoutDates).orderBy(asc(blackoutDates.startDate))
}

/** The weekend of the World Cup final in a World Cup year, when it is known; null otherwise. */
export async function getWorldCupFinal(year: number): Promise<FinalWeekend | null> {
  if (!isWorldCupYear(year)) return null
  const [row] = await db.select().from(settings).where(eq(settings.key, worldCupSettingKey(year)))
  const set = row?.value as Partial<FinalWeekend> | undefined
  if (set?.startDate && set?.endDate) return { startDate: set.startDate, endDate: set.endDate }
  return KNOWN_FINALS[year] ?? null
}

export async function setWorldCupFinal(actorId: string, year: number, weekend: FinalWeekend | null) {
  if (!isWorldCupYear(year)) throw new Error(`${year} is not a World Cup year`)
  const key = worldCupSettingKey(year)
  if (!weekend) await db.delete(settings).where(eq(settings.key, key))
  else await db.insert(settings).values({ key, value: weekend }).onConflictDoUpdate({ target: settings.key, set: { value: weekend } })
  await audit(actorId, 'dates.world_cup', { year, ...(weekend ?? { cleared: true }) })
}

/**
 * The dates to avoid in one year: yearly dates moved to that year, one-off dates in it, and
 * the World Cup final weekend in a World Cup year (as a blocker).
 */
export async function blackoutsFor(year: number) {
  const [rows, final] = await Promise.all([listBlackouts(), getWorldCupFinal(year)])
  const dated = inYear(rows, year)
  if (!final) return dated
  const worldCup = { id: 'world-cup', ...final, note: WORLD_CUP_NOTE, blocking: true, yearly: false, createdAt: new Date(0) }
  return [...dated, worldCup].sort((a, b) => a.startDate.localeCompare(b.startDate))
}

export async function addBlackouts(
  actorId: string,
  ranges: { startDate: string; endDate: string; note?: string | null; blocking?: boolean; yearly?: boolean }[],
) {
  const clean = ranges
    .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.startDate) && /^\d{4}-\d{2}-\d{2}$/.test(r.endDate))
    .map((r) => (r.startDate <= r.endDate ? r : { ...r, startDate: r.endDate, endDate: r.startDate }))
  if (clean.length) await db.insert(blackoutDates).values(clean.map((r) => ({ ...r, note: r.note ?? null, blocking: r.blocking ?? true, yearly: r.yearly ?? false })))
  await audit(actorId, 'blackouts.add', { count: clean.length })
  return clean.length
}

/** Make a date to avoid repeat every year, or apply to its own year only. */
export async function setBlackoutYearly(actorId: string, id: string, yearly: boolean) {
  await db.update(blackoutDates).set({ yearly }).where(eq(blackoutDates.id, id))
  await audit(actorId, 'blackouts.yearly', { id, yearly })
}

export async function removeBlackout(actorId: string, id: string) {
  await db.delete(blackoutDates).where(eq(blackoutDates.id, id))
  await audit(actorId, 'blackouts.remove', { id })
}

// ---------------------------------------------------------------------------
// Date poll
// ---------------------------------------------------------------------------

export async function generateDateOptions(
  actorId: string,
  tripId: string,
  opts: { from: string; to: string; startWeekday: number; nights: number },
) {
  // Dates marked "not a blocker" are shown to voters but do not rule a window out.
  const years = [...new Set([opts.from, opts.to].map((d) => Number(d.slice(0, 4))))]
  const blackouts = (await Promise.all(years.map(blackoutsFor))).flat().filter((b) => b.blocking)
  const windows = generateWindows(opts, blackouts)
  // Nobody's answers are thrown away needlessly: an option that is still in the new set stays
  // exactly as it is, answers included. Only options that drop out are removed, and the
  // answers that go with them are written to the audit log first.
  const existing = await db.select().from(dateOptions).where(eq(dateOptions.tripYearId, tripId))
  const key = (w: { startDate: string; endDate: string }) => `${w.startDate}|${w.endDate}`
  const wanted = new Set(windows.map(key))
  const have = new Set(existing.map(key))
  const dropped = existing.filter((o) => !wanted.has(key(o)))
  const added = windows.filter((w) => !have.has(key(w)))
  const lostAnswers = await answersFor(dropped)
  if (dropped.length) await db.delete(dateOptions).where(inArray(dateOptions.id, dropped.map((o) => o.id)))
  if (added.length) await db.insert(dateOptions).values(added.map((w) => ({ ...w, tripYearId: tripId })))
  await audit(actorId, 'dates.generate', {
    tripId,
    ...opts,
    count: windows.length,
    kept: existing.length - dropped.length,
    added: added.length,
    removed: dropped.map((o) => ({ startDate: o.startDate, endDate: o.endDate })),
    removedAnswers: lostAnswers,
  })
  return { count: windows.length, kept: existing.length - dropped.length, added: added.length, removed: dropped.length, answersLost: lostAnswers.length }
}

/** The answers given for these options, in a form that can be read back from the audit log. */
async function answersFor(options: { id: string; startDate: string; endDate: string }[]) {
  if (!options.length) return []
  const rows = await db
    .select({ memberId: dateResponses.memberId, dateOptionId: dateResponses.dateOptionId, status: dateResponses.status, note: dateResponses.note })
    .from(dateResponses)
    .where(inArray(dateResponses.dateOptionId, options.map((o) => o.id)))
  // Notes are kept in this record too, so removing an option never loses what someone wrote.
  return rows.map((r) => ({ memberId: r.memberId, startDate: options.find((o) => o.id === r.dateOptionId)!.startDate, status: r.status, ...(r.note ? { note: r.note } : {}) }))
}

/** Add one window to the poll without touching the others or anyone's answers. */
export async function addDateOption(actorId: string, tripId: string, range: { startDate: string; endDate: string }) {
  const existing = await db.select().from(dateOptions).where(eq(dateOptions.tripYearId, tripId))
  if (existing.some((o) => o.startDate === range.startDate)) throw new Error('There is already an option that starts that day.')
  await db.insert(dateOptions).values({ tripYearId: tripId, startDate: range.startDate, endDate: range.endDate })
  await audit(actorId, 'dates.add_option', { tripId, ...range })
}

/** Remove one window from the poll, along with the answers given for it. Returns how many answers went with it. */
export async function removeDateOption(actorId: string, tripId: string, dateOptionId: string) {
  const [o] = await db.select().from(dateOptions).where(and(eq(dateOptions.id, dateOptionId), eq(dateOptions.tripYearId, tripId)))
  if (!o) throw new Error('That option is no longer on the list.')
  const trip = await getTrip(tripId)
  if (trip?.startDate === o.startDate && trip.endDate === o.endDate) throw new Error('Those are the locked dates. Unlock them on the Dates page first.')
  const answers = await answersFor([o])
  await db.delete(dateOptions).where(eq(dateOptions.id, o.id))
  // The answers are kept in the audit log, so a removal by mistake can be put right.
  await audit(actorId, 'dates.remove_option', { tripId, startDate: o.startDate, endDate: o.endDate, answers: answers.length, removedAnswers: answers })
  return { ...o, answers: answers.length }
}

export async function setDateResponse(memberId: string, dateOptionId: string, status: DateResponse) {
  await db
    .insert(dateResponses)
    .values({ memberId, dateOptionId, status })
    .onConflictDoUpdate({ target: [dateResponses.memberId, dateResponses.dateOptionId], set: { status } })
}

export const MAX_DATE_NOTE = 200

/**
 * Add, change or clear the note on a member's answer for one date option. The note goes with
 * an answer, so there must be one. Returns the stored note (null when cleared).
 */
export async function setDateNote(memberId: string, dateOptionId: string, note: string): Promise<string | null> {
  const clean = note.replace(/\s+/g, ' ').trim().slice(0, MAX_DATE_NOTE) || null
  const [row] = await db
    .update(dateResponses)
    .set({ note: clean })
    .where(and(eq(dateResponses.memberId, memberId), eq(dateResponses.dateOptionId, dateOptionId)))
    .returning({ note: dateResponses.note })
  if (!row) throw new Error('Pick Yes, Maybe or No first, then add your note.')
  return row.note
}

export async function getDatePoll(tripId: string, memberId: string) {
  const options = await db
    .select()
    .from(dateOptions)
    .where(eq(dateOptions.tripYearId, tripId))
    .orderBy(asc(dateOptions.startDate))
  const ids = options.map((o) => o.id)
  const responses = ids.length
    ? await db.select().from(dateResponses).where(inArray(dateResponses.dateOptionId, ids))
    : []
  const active = await db.select({ id: members.id, name: members.name }).from(members).where(eq(members.isActive, true)).orderBy(asc(members.name))

  const rows = options.map((o) => {
    const rs = responses.filter((r) => r.dateOptionId === o.id)
    const names = (s: DateResponse) => rs.filter((r) => r.status === s).map((r) => active.find((m) => m.id === r.memberId)?.name ?? '?').sort((a, b) => a.localeCompare(b))
    return {
      ...o,
      yes: rs.filter((r) => r.status === 'yes').length,
      maybe: rs.filter((r) => r.status === 'maybe').length,
      no: rs.filter((r) => r.status === 'no').length,
      yesNames: names('yes'),
      maybeNames: names('maybe'),
      noNames: names('no'),
      // Who said No, with their ids: an admin can ask one of them whether that No is final.
      nos: rs
        .filter((r) => r.status === 'no')
        .flatMap((r) => active.filter((m) => m.id === r.memberId))
        .sort((a, b) => a.name.localeCompare(b.name)),
      // Active members with no answer for this window.
      waitingNames: active.filter((m) => !rs.some((r) => r.memberId === m.id)).map((m) => m.name),
      mine: rs.find((r) => r.memberId === memberId)?.status ?? null,
      myNote: rs.find((r) => r.memberId === memberId)?.note ?? null,
      // What people said about their answer, by name.
      notes: rs
        .filter((r) => r.note)
        .map((r) => ({ memberId: r.memberId, name: active.find((m) => m.id === r.memberId)?.name ?? '?', status: r.status, note: r.note! }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }
  })
  const responded = new Set(responses.map((r) => r.memberId))
  return {
    options: rows,
    ranked: rankWindows(rows),
    missing: active.filter((m) => !responded.has(m.id)),
    memberCount: active.length,
  }
}

// --- Tentative dates ----------------------------------------------------------
// The window the admins have told everyone is the likely one, while the poll is still open.
const TENTATIVE_KEY = 'trip.tentativeDates'

/** The date option announced as tentative for this trip, or null. Gone once that option is removed. */
export async function getTentativeDates(tripId: string) {
  const [row] = await db.select().from(settings).where(eq(settings.key, TENTATIVE_KEY))
  const set = row?.value as { tripId?: string; optionId?: string } | undefined
  if (set?.tripId !== tripId || !set.optionId) return null
  const [option] = await db.select().from(dateOptions).where(and(eq(dateOptions.id, set.optionId), eq(dateOptions.tripYearId, tripId)))
  return option ?? null
}

export async function setTentativeDates(actorId: string, tripId: string, dateOptionId: string) {
  const [option] = await db.select().from(dateOptions).where(and(eq(dateOptions.id, dateOptionId), eq(dateOptions.tripYearId, tripId)))
  if (!option) throw new Error('Unknown date option')
  const value = { tripId, optionId: option.id }
  await db.insert(settings).values({ key: TENTATIVE_KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } })
  await audit(actorId, 'dates.tentative', { tripId, startDate: option.startDate, endDate: option.endDate })
  return option
}

export async function lockDates(actorId: string, tripId: string, dateOptionId: string | null, manual?: { startDate: string; endDate: string }) {
  let range = manual
  if (dateOptionId) {
    const [o] = await db.select().from(dateOptions).where(and(eq(dateOptions.id, dateOptionId), eq(dateOptions.tripYearId, tripId)))
    if (!o) throw new Error('Unknown date option')
    range = { startDate: o.startDate, endDate: o.endDate }
  }
  if (!range) throw new Error('No dates given')
  const trip = await getTrip(tripId)
  // Locking dates finishes the "Pick dates" stage, so reminders for the poll stop.
  const stage = trip?.stage === 'dates' ? 'site' : (trip?.stage ?? 'kickoff')
  await db.update(tripYears).set({ startDate: range.startDate, endDate: range.endDate, stage }).where(eq(tripYears.id, tripId))
  await audit(actorId, 'dates.lock', { tripId, ...range })
}

export async function unlockDates(actorId: string, tripId: string) {
  const trip = await getTrip(tripId)
  // Reopening the poll before a site is chosen goes back to "Pick dates".
  const stage = trip?.stage === 'site' && !trip.siteId ? 'dates' : (trip?.stage ?? 'kickoff')
  await db.update(tripYears).set({ startDate: null, endDate: null, stage }).where(eq(tripYears.id, tripId))
  await audit(actorId, 'dates.unlock', { tripId })
}

// ---------------------------------------------------------------------------
// Site votes and choice
// ---------------------------------------------------------------------------

export async function voteForSite(memberId: string, tripId: string, siteId: string) {
  const [trip] = await db.select({ max: tripYears.maxSiteVotes }).from(tripYears).where(eq(tripYears.id, tripId))
  if (!trip) throw new Error('Unknown trip')
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(siteVotes)
    .where(and(eq(siteVotes.tripYearId, tripId), eq(siteVotes.memberId, memberId)))
  if (count >= trip.max) throw new Error(`You've used all ${trip.max} votes. Remove one to vote for this site.`)
  // A vote for a site replaces the member's vote against it.
  await db.transaction(async (tx) => {
    await tx.insert(siteVotes).values({ tripYearId: tripId, memberId, siteId }).onConflictDoNothing()
    await tx.delete(siteDownvotes).where(and(eq(siteDownvotes.tripYearId, tripId), eq(siteDownvotes.memberId, memberId), eq(siteDownvotes.siteId, siteId)))
  })
}

export const DOWNVOTE_NOTE_MAX = 200

/**
 * Vote against a site, saying why. Replaces the member's vote for it, if they had one, and
 * does not use up any of their votes. Voting against again replaces the reason.
 */
export async function downvoteSite(memberId: string, tripId: string, siteId: string, note: string) {
  const reason = note.replace(/\s+/g, ' ').trim()
  if (!reason) throw new Error('Say why you are voting against this site.')
  if (reason.length > DOWNVOTE_NOTE_MAX) throw new Error(`Keep the reason under ${DOWNVOTE_NOTE_MAX} characters.`)
  await db.transaction(async (tx) => {
    await tx
      .insert(siteDownvotes)
      .values({ tripYearId: tripId, memberId, siteId, note: reason })
      .onConflictDoUpdate({ target: [siteDownvotes.tripYearId, siteDownvotes.memberId, siteDownvotes.siteId], set: { note: reason } })
    await tx.delete(siteVotes).where(and(eq(siteVotes.tripYearId, tripId), eq(siteVotes.memberId, memberId), eq(siteVotes.siteId, siteId)))
  })
  return reason
}

export async function removeDownvote(memberId: string, tripId: string, siteId: string) {
  await db
    .delete(siteDownvotes)
    .where(and(eq(siteDownvotes.tripYearId, tripId), eq(siteDownvotes.memberId, memberId), eq(siteDownvotes.siteId, siteId)))
}

export async function getDownvotes(tripId: string) {
  return db
    .select({ siteId: siteDownvotes.siteId, memberId: siteDownvotes.memberId, name: members.name, note: siteDownvotes.note })
    .from(siteDownvotes)
    .innerJoin(members, eq(members.id, siteDownvotes.memberId))
    .where(eq(siteDownvotes.tripYearId, tripId))
    .orderBy(siteDownvotes.createdAt)
}

export async function removeVote(memberId: string, tripId: string, siteId: string) {
  await db
    .delete(siteVotes)
    .where(and(eq(siteVotes.tripYearId, tripId), eq(siteVotes.memberId, memberId), eq(siteVotes.siteId, siteId)))
}

export async function getVotes(tripId: string) {
  return db
    .select({ siteId: siteVotes.siteId, memberId: siteVotes.memberId, name: members.name })
    .from(siteVotes)
    .innerJoin(members, eq(members.id, siteVotes.memberId))
    .where(eq(siteVotes.tripYearId, tripId))
}

export async function chooseSite(actorId: string, tripId: string, siteId: string | null, backupIds: string[] = []) {
  const trip = await getTrip(tripId)
  // Choosing the site finishes "Pick site"; clearing it during "Get permits" goes back.
  const stage = siteId && trip?.stage === 'site' ? 'permits' : !siteId && trip?.stage === 'permits' ? 'site' : (trip?.stage ?? 'kickoff')
  await db.update(tripYears).set({ siteId, stage }).where(eq(tripYears.id, tripId))
  await db.delete(tripBackupSites).where(eq(tripBackupSites.tripYearId, tripId))
  const backups = backupIds.filter((id) => id && id !== siteId)
  if (backups.length) {
    await db.insert(tripBackupSites).values(backups.map((id, i) => ({ tripYearId: tripId, siteId: id, rank: i + 1 })))
  }
  await audit(actorId, 'site.choose', { tripId, siteId, backups })
}

export async function getBackups(tripId: string) {
  return db
    .select({ rank: tripBackupSites.rank, site: sites })
    .from(tripBackupSites)
    .innerJoin(sites, eq(sites.id, tripBackupSites.siteId))
    .where(eq(tripBackupSites.tripYearId, tripId))
    .orderBy(asc(tripBackupSites.rank))
}

// ---------------------------------------------------------------------------
// Attendance
// ---------------------------------------------------------------------------

export async function setAttendance(memberId: string, tripId: string, status: 'in' | 'maybe' | 'out', notes?: string | null) {
  await db
    .insert(attendance)
    .values({ memberId, tripYearId: tripId, status, notes: notes ?? null })
    .onConflictDoUpdate({ target: [attendance.tripYearId, attendance.memberId], set: { status, notes: notes ?? null } })
}

export async function getAttendance(tripId: string) {
  const active = await db.select({ id: members.id, name: members.name }).from(members).where(eq(members.isActive, true)).orderBy(asc(members.name))
  const rows = await db.select().from(attendance).where(eq(attendance.tripYearId, tripId))
  return active.map((m) => {
    const r = rows.find((x) => x.memberId === m.id)
    return { ...m, status: r?.status ?? null, notes: r?.notes ?? null }
  })
}

// ---------------------------------------------------------------------------
// Archive: a finished trip becomes a history entry
// ---------------------------------------------------------------------------

/** Undo an archive: the trip goes back to its last working stage. Its History entry stays and is updated when archived again. */
export async function reopenTrip(actorId: string, tripId: string) {
  const trip = await getTrip(tripId)
  if (!trip) throw new Error('Unknown trip')
  if (trip.stage !== 'archive') throw new Error('That trip is not archived')
  const [newer] = await db.select({ id: tripYears.id }).from(tripYears).where(sql`${tripYears.year} > ${trip.year}`).limit(1)
  if (newer) throw new Error('A later trip has already been started')
  await db.update(tripYears).set({ stage: 'trip' }).where(eq(tripYears.id, tripId))
  await audit(actorId, 'trip.reopen', { tripId })
}

export async function archiveTrip(actorId: string, tripId: string) {
  const trip = await getTrip(tripId)
  if (!trip) throw new Error('Unknown trip')
  const [site] = trip.siteId ? await db.select().from(sites).where(eq(sites.id, trip.siteId)) : []
  const [existing] = await db.select().from(pastTrips).where(eq(pastTrips.year, trip.year))
  const values = {
    year: trip.year,
    startDate: trip.startDate,
    endDate: trip.endDate,
    siteId: trip.siteId,
    locationName: site?.name ?? null,
    hikeMiles: site?.distanceMiles ?? null,
    elevationGainFt: site?.elevationGainFt ?? null,
    campElevationFt: site?.campElevationFt ?? null,
  }
  const pastTripId = existing
    ? (await db.update(pastTrips).set(values).where(eq(pastTrips.id, existing.id)).returning())[0].id
    : (await db.insert(pastTrips).values(values).returning())[0].id
  const going = await db.select({ memberId: attendance.memberId }).from(attendance).where(and(eq(attendance.tripYearId, tripId), eq(attendance.status, 'in')))
  if (going.length) await db.insert(pastTripAttendees).values(going.map((g) => ({ pastTripId, memberId: g.memberId }))).onConflictDoNothing()
  await db.update(tripYears).set({ stage: 'archive' }).where(eq(tripYears.id, tripId))
  await audit(actorId, 'trip.archive', { tripId, pastTripId })
  return pastTripId
}
