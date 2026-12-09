import { beforeEach, describe, expect, it, vi } from 'vitest'

// The date poll end to end, through the same server actions the buttons call.
type Who = { id: string; name: string; email: string; role: 'admin' | 'member' }
let current: Who | null = null
vi.mock('@/server/session', () => ({
  memberOrThrow: async () => {
    if (!current) throw new Error('Not signed in')
    return current
  },
  adminOrThrow: async () => {
    if (!current) throw new Error('Not signed in')
    if (current.role !== 'admin') throw new Error('Admins only')
    return current
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

import { desc, eq } from 'drizzle-orm'
import { freshDb, seedMember } from './db'
import type { Db } from '@/db'
import { auditLog } from '@/db/schema'
import { weekday } from '@/lib/dates'
import { blackoutsFor, createTrip, generateDateOptions, getActiveTrip, getDatePoll, getWorldCupFinal, listBlackouts, setWorldCupFinal } from '@/server/trips'
import { getDatePrompt, getTodos } from '@/server/dashboard'
import {
  addBlackout,
  addDateOptionByHand,
  changeStage,
  changeStageFromForm,
  importBlackouts,
  makeDateOptions,
  removeDateOptionByHand,
} from '@/app/(app)/admin/actions'
import { STAGE_GUIDE, stageChangeNote } from '@/lib/stage-guide'
import { lockDateOption, noteOnDate, respondToDate, unlockTripDates } from '@/app/(app)/dates/actions'

const form = (fields: Record<string, string>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}
/** The values the Admin → Dates form is pre-filled with for a 2027 trip. */
const DEFAULTS = { from: '2027-06-01', to: '2027-08-31', startWeekday: '3', nights: '4' }

let db: Db
let admin: Who
let ann: Who
let bob: Who
let tripId: string
const as = (who: Who | null) => {
  current = who
}

beforeEach(async () => {
  db = await freshDb()
  const who = async (name: string, role: 'admin' | 'member'): Promise<Who> => {
    const m = await seedMember(db, { name, role })
    return { id: m.id, name: m.name, email: m.email, role }
  }
  admin = await who('Admin', 'admin')
  ann = await who('Ann', 'member')
  bob = await who('Bob', 'member')
  tripId = (await createTrip(admin.id, 2027)).id
  as(admin)
})

describe('setting up the poll', () => {
  it('the default form makes 13 Wednesday-to-Sunday windows for summer 2027', async () => {
    const res = await makeDateOptions(form(DEFAULTS))
    expect(res).toEqual({
      ok: true,
      data: '13 date options created. The poll is open: the stage moved to "Pick dates". Invite everyone from the Trip tab.',
    })
    expect((await getActiveTrip())?.stage).toBe('dates')
    const { options } = await getDatePoll(tripId, admin.id)
    expect(options).toHaveLength(13)
    expect(options[0]).toMatchObject({ startDate: '2027-06-02', endDate: '2027-06-06' })
    expect(options[12]).toMatchObject({ startDate: '2027-08-25', endDate: '2027-08-29' })
    expect(options.every((o) => weekday(o.startDate) === 3 && weekday(o.endDate) === 0)).toBe(true)
  })

  it('leaves out every window that touches a blackout date', async () => {
    expect(await importBlackouts(form({ text: '2027-07-04\n7/10/2027 - 7/12/2027, a wedding' }))).toMatchObject({ ok: true })
    await makeDateOptions(form(DEFAULTS))
    const starts = (await getDatePoll(tripId, admin.id)).options.map((o) => o.startDate)
    expect(starts).toHaveLength(11)
    expect(starts).not.toContain('2027-06-30') // ends on July 4
    expect(starts).not.toContain('2027-07-07') // runs through July 10 and 11
  })

  it('adds one blackout from the calendar and says what it affects', async () => {
    expect(await addBlackout(form({ startDate: '2027-07-10', endDate: '2027-07-12', note: 'a wedding' }))).toEqual({
      ok: true,
      data: 'Added Jul 10 – 12, 2027 (3 days). Windows that touch these dates will be left out when you generate date options.',
    })
    await makeDateOptions(form(DEFAULTS))
    expect((await getDatePoll(tripId, admin.id)).options).toHaveLength(12)
    // A new blackout does not change options that already exist; it says how many it touches.
    expect(await addBlackout(form({ startDate: '2027-07-04', endDate: '' }))).toEqual({
      ok: true,
      data: 'Added Jul 4, 2027 (1 day). 1 of the 12 date options in the poll touches these dates and is still in it: Jun 30 – Jul 4. Remove it in the Date options list.',
    })
    expect(await addBlackout(form({ startDate: '2027-09-20', endDate: '2027-09-21' }))).toMatchObject({ ok: true, data: expect.stringContaining('None of the date options in the poll touch these dates.') })
    expect(await addBlackout(form({ startDate: '2027-07-04', endDate: '2027-07-04' }))).toEqual({ ok: false, error: 'Jul 4 is already on the list.' })
    expect(await addBlackout(form({ startDate: '', endDate: '' }))).toEqual({ ok: false, error: 'Pick a start date on the calendar.' })
    expect(await addBlackout(form({ startDate: '2026-07-10', endDate: '' }))).toEqual({
      ok: true,
      data: 'Added Jul 10, 2026 (1 day). Check the year: these dates are not in 2027, so they will not affect Chuckfest 2027.',
    })
    as(ann)
    expect(await addBlackout(form({ startDate: '2027-08-01', endDate: '2027-08-02' }))).toEqual({ ok: false, error: 'Admins only' })
    as(admin)
  })

  it('a date marked "not a blocker" is recorded but does not rule out a window', async () => {
    expect(await addBlackout(form({ startDate: '2027-08-05', endDate: '', note: 'Alex: Birthday', blocking: 'no' }))).toEqual({
      ok: true,
      data: 'Noted Aug 5, 2027 (1 day) as not a blocker. No date options are ruled out; voters see the note on any window that touches it.',
    })
    await addBlackout(form({ startDate: '2027-07-30', endDate: '', note: 'Jason: Birthday - kid' }))
    await makeDateOptions(form(DEFAULTS))
    const starts = (await getDatePoll(tripId, admin.id)).options.map((o) => o.startDate)
    expect(starts).toHaveLength(12)
    expect(starts).not.toContain('2027-07-28') // ruled out by July 30
    expect(starts).toContain('2027-08-04') // Aug 4 – 8 includes the noted Aug 5 and stays in
    const stored = await listBlackouts()
    expect(stored.map((b) => [b.startDate, b.blocking])).toEqual([['2027-07-30', true], ['2027-08-05', false]])
  })

  it('changing the stage by hand says what the new stage does, and what would make it do nothing', async () => {
    expect(await changeStage('dates')).toEqual({
      ok: true,
      data: `The stage is now "Pick dates". ${STAGE_GUIDE.dates.now} There are no date options yet, so members have nothing to answer. Generate them on the Dates tab.`,
    })
    expect((await getActiveTrip())?.stage).toBe('dates')
    await makeDateOptions(form(DEFAULTS))
    expect(await changeStageFromForm(form({ stage: 'dates' }))).toEqual({ ok: true, data: `The stage is now "Pick dates". ${STAGE_GUIDE.dates.now}` })
    expect(await changeStageFromForm(form({ stage: 'site' }))).toMatchObject({ ok: true, data: expect.stringContaining('Dates are not locked yet.') })
    expect(await changeStageFromForm(form({ stage: 'permits' }))).toMatchObject({ ok: true, data: expect.stringContaining('No site is chosen yet') })
    expect(await changeStageFromForm(form({ stage: 'kickoff' }))).toMatchObject({ ok: true, data: expect.stringContaining('Planning has not opened to members yet') })
    // Archiving ends planning, so it is never a side effect of the stage picker.
    expect(await changeStageFromForm(form({ stage: 'archive' }))).toEqual({ ok: false, error: 'Use the Archive button to archive the trip.' })
    expect(await changeStageFromForm(form({ stage: 'nonsense' }))).toEqual({ ok: false, error: 'Unknown stage' })
    expect((await getActiveTrip())?.stage).toBe('kickoff')
    as(ann)
    expect(await changeStage('dates')).toEqual({ ok: false, error: 'Admins only' })
    as(admin)
    expect(stageChangeNote('dates', { startDate: '2027-07-14', siteId: null }, 12)).toContain('Dates are already locked')
    expect(stageChangeNote('site', { startDate: '2027-07-14', siteId: 'x' }, 12)).toContain('A site is already chosen')
  })

  it('an admin can add one option and remove one, without disturbing the rest', async () => {
    await addBlackout(form({ startDate: '2027-07-30', endDate: '', note: 'Jason: Birthday - kid' }))
    await addBlackout(form({ startDate: '2027-09-17', endDate: '', note: 'Alex: Birthday', blocking: 'no' }))
    await makeDateOptions(form(DEFAULTS))
    const before = (await getDatePoll(tripId, admin.id)).options
    expect(before).toHaveLength(12)
    as(ann)
    await respondToDate(before[0].id, 'yes')
    await respondToDate(before[1].id, 'maybe')
    expect(await addDateOptionByHand(form({ startDate: '2027-09-08', endDate: '2027-09-12' }))).toEqual({ ok: false, error: 'Admins only' })
    as(admin)

    expect(await addDateOptionByHand(form({ startDate: '2027-09-08', endDate: '2027-09-12' }))).toEqual({
      ok: true,
      data: 'Added Sep 8 – 12 (4 nights). Nobody has answered it yet, so everyone is asked again.',
    })
    // Blackouts are reported, not enforced, when an admin adds an option by hand.
    expect(await addDateOptionByHand(form({ startDate: '2027-07-28', endDate: '2027-08-01' }))).toMatchObject({
      ok: true,
      data: expect.stringContaining('It touches a blackout: Jul 30 (Jason: Birthday - kid).'),
    })
    expect(await addDateOptionByHand(form({ startDate: '2027-09-15', endDate: '2027-09-19' }))).toMatchObject({
      ok: true,
      data: expect.stringContaining('Voters will see this note on it: Sep 17 (Alex: Birthday).'),
    })
    expect(await addDateOptionByHand(form({ startDate: '2027-09-08', endDate: '2027-09-11' }))).toEqual({ ok: false, error: 'There is already an option that starts that day.' })
    expect(await addDateOptionByHand(form({ startDate: '2027-09-08', endDate: '2027-09-08' }))).toEqual({ ok: false, error: 'The last day must be after the first day.' })
    expect(await addDateOptionByHand(form({ startDate: '2027-09-01', endDate: '2027-09-30' }))).toEqual({ ok: false, error: 'That is more than two weeks. Check the dates.' })
    expect(await addDateOptionByHand(form({ startDate: '', endDate: '' }))).toEqual({ ok: false, error: 'Pick the first and last day of the trip.' })

    let poll = await getDatePoll(tripId, admin.id)
    expect(poll.options).toHaveLength(15)
    // Ann's answers to the original options are kept.
    expect(poll.options.find((o) => o.id === before[0].id)).toMatchObject({ yes: 1 })
    expect(poll.options.filter((o) => o.yes + o.maybe + o.no > 0)).toHaveLength(2)

    expect(await removeDateOptionByHand(before[0].id)).toEqual({ ok: true, data: 'Removed Jun 2 – 6, with 1 answer.' })
    expect(await removeDateOptionByHand(before[0].id)).toEqual({ ok: false, error: 'That option is no longer on the list.' })
    poll = await getDatePoll(tripId, admin.id)
    expect(poll.options).toHaveLength(14)
    expect(poll.options.find((o) => o.id === before[1].id)).toMatchObject({ maybe: 1 })

    // The locked dates cannot be removed from under the trip.
    await lockDateOption(before[1].id)
    expect(await removeDateOptionByHand(before[1].id)).toEqual({ ok: false, error: 'Those are the locked dates. Unlock them on the Dates page first.' })
    as(ann)
    expect(await removeDateOptionByHand(before[2].id)).toEqual({ ok: false, error: 'Admins only' })
    as(admin)
  })

  it('dates typed without a year are saved for the trip year, and a wrong year is called out', async () => {
    await makeDateOptions(form(DEFAULTS))
    expect(await importBlackouts(form({ text: "July 10-20 Mom's 80th birthday family vacation" }))).toEqual({
      ok: true,
      data: "Added Jul 10 – 20, 2027 (Mom's 80th birthday family vacation). 2 of the 13 date options in the poll touch these dates and are still in it: Jul 7 – 11, Jul 14 – 18. Remove them in the Date options list.",
    })
    expect((await listBlackouts()).map((b) => [b.startDate, b.endDate, b.note])).toEqual([['2027-07-10', '2027-07-20', "Mom's 80th birthday family vacation"]])
    expect(await importBlackouts(form({ text: '7/10/2026 chris vacation' }))).toEqual({
      ok: true,
      data: 'Added Jul 10, 2026 (chris vacation). Check the year: these dates are not in 2027, so they will not affect Chuckfest 2027.',
    })
    expect(await importBlackouts(form({ text: 'sometime in July' }))).toMatchObject({ ok: false, error: expect.stringContaining('No dates found') })
  })

  it('only an admin can generate options, and bad input is refused', async () => {
    as(ann)
    expect(await makeDateOptions(form(DEFAULTS))).toEqual({ ok: false, error: 'Admins only' })
    as(admin)
    expect(await makeDateOptions(form({ ...DEFAULTS, from: '2027-09-01' }))).toEqual({ ok: false, error: 'Pick a valid date range' })
    expect(await makeDateOptions(form({ ...DEFAULTS, nights: '0' }))).toEqual({ ok: false, error: 'Check the start day and trip length' })
  })

  it('rebuilding the options keeps the answers for every option that is still in the set', async () => {
    await makeDateOptions(form(DEFAULTS))
    const before = (await getDatePoll(tripId, admin.id)).options
    as(ann)
    await respondToDate(before[0].id, 'yes') // Jun 2 – 6
    await respondToDate(before[5].id, 'maybe') // Jul 7 – 11
    as(admin)
    expect(await makeDateOptions(form(DEFAULTS))).toEqual({ ok: false, error: 'Tick the box to confirm rebuilding the options.' })

    // Same range again: nothing changes and nothing is lost.
    expect(await makeDateOptions(form({ ...DEFAULTS, confirmReplace: 'on' }))).toEqual({
      ok: true,
      data: '13 date options in the poll now. Kept 13 with their answers, added 0, removed 0.',
    })
    let after = await getDatePoll(tripId, ann.id)
    expect(after.options.map((o) => o.id)).toEqual(before.map((o) => o.id))
    expect(after.options[0]).toMatchObject({ yes: 1, mine: 'yes' })
    expect(after.options[5]).toMatchObject({ maybe: 1, mine: 'maybe' })

    // A blackout takes Jul 7 – 11 out; Ann's answer to it goes, and is written down first.
    await addBlackout(form({ startDate: '2027-07-10', endDate: '2027-07-10', note: 'a wedding' }))
    expect(await makeDateOptions(form({ ...DEFAULTS, confirmReplace: 'on' }))).toEqual({
      ok: true,
      data: '12 date options in the poll now. Kept 12 with their answers, added 0, removed 1. 1 answer went with the removed options; they are recorded in the audit log.',
    })
    after = await getDatePoll(tripId, ann.id)
    expect(after.options[0]).toMatchObject({ startDate: '2027-06-02', yes: 1, mine: 'yes' })
    expect(after.options.some((o) => o.startDate === '2027-07-07')).toBe(false)
    const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, 'dates.generate')).orderBy(desc(auditLog.createdAt)).limit(1)
    expect(entry.details).toMatchObject({
      removed: [{ startDate: '2027-07-07', endDate: '2027-07-11' }],
      removedAnswers: [{ memberId: ann.id, startDate: '2027-07-07', status: 'maybe' }],
    })

    // Removing one option by hand records its answers the same way.
    await removeDateOptionByHand(before[0].id)
    const [removal] = await db.select().from(auditLog).where(eq(auditLog.action, 'dates.remove_option'))
    expect(removal.details).toMatchObject({ removedAnswers: [{ memberId: ann.id, startDate: '2027-06-02', status: 'yes' }] })
  })
})

describe('answering', () => {
  beforeEach(async () => {
    await makeDateOptions(form(DEFAULTS))
  })

  it('records yes, maybe and no, lets a member change their mind, and tallies by name', async () => {
    const [o1, o2] = (await getDatePoll(tripId, admin.id)).options
    as(ann)
    expect(await respondToDate(o1.id, 'yes')).toMatchObject({ ok: true })
    await respondToDate(o2.id, 'no')
    as(bob)
    await respondToDate(o1.id, 'maybe')
    as(ann)
    await respondToDate(o1.id, 'maybe') // changes her mind

    const poll = await getDatePoll(tripId, ann.id)
    expect(poll.options[0]).toMatchObject({ yes: 0, maybe: 2, no: 0, mine: 'maybe' })
    expect([...poll.options[0].maybeNames].sort()).toEqual(['Ann', 'Bob'])
    expect(poll.options[1]).toMatchObject({ yes: 0, maybe: 0, no: 1, mine: 'no', noNames: ['Ann'] })
    expect(poll.options[2].mine).toBeNull()
    expect(poll.missing.map((m) => m.name)).toEqual(['Admin'])
    expect(poll.memberCount).toBe(3)
  })

  it('ranks by most yes, then most maybe, then fewest no, then earliest', async () => {
    const [o1, o2, o3, o4] = (await getDatePoll(tripId, admin.id)).options
    as(ann)
    await respondToDate(o3.id, 'yes')
    await respondToDate(o2.id, 'maybe')
    await respondToDate(o1.id, 'no')
    as(bob)
    await respondToDate(o3.id, 'yes')
    await respondToDate(o4.id, 'yes')
    await respondToDate(o2.id, 'maybe')
    as(admin)
    await respondToDate(o4.id, 'maybe')

    const ranked = (await getDatePoll(tripId, admin.id)).ranked.map((r) => r.startDate)
    // o3: 2 yes · o4: 1 yes, 1 maybe · o2: 2 maybe · untouched windows in date order · o1 last (1 no)
    expect(ranked.slice(0, 3)).toEqual([o3.startDate, o4.startDate, o2.startDate])
    expect(ranked.at(-1)).toBe(o1.startDate)
  })

  it('refuses a signed-out visitor, an unknown option and an unknown answer', async () => {
    const [o1] = (await getDatePoll(tripId, admin.id)).options
    as(null)
    expect(await respondToDate(o1.id, 'yes')).toEqual({ ok: false, error: 'Not signed in' })
    as(ann)
    expect(await respondToDate('not-an-option', 'yes')).toEqual({ ok: false, error: 'That date option no longer exists' })
    // @ts-expect-error deliberately invalid
    expect(await respondToDate(o1.id, 'perhaps')).toEqual({ ok: false, error: 'Unknown answer' })
  })

  it('shows a to-do on the home page as soon as the windows are generated, and counts down', async () => {
    // Generating the windows moved the stage from Kickoff to "Pick dates", which is what turns the to-do on.
    const open = (await getActiveTrip())!
    expect(open.stage).toBe('dates')
    expect((await getTodos(open, ann.id)).map((t) => t.label)).toEqual(['Mark which dates work for you'])

    as(ann)
    const { options } = await getDatePoll(tripId, ann.id)
    for (const o of options.slice(0, 10)) await respondToDate(o.id, 'no')
    expect((await getTodos(open, ann.id)).map((t) => t.label)).toEqual(['Answer the last 3 date options'])
    for (const o of options.slice(10)) await respondToDate(o.id, 'yes')
    expect(await getTodos(open, ann.id)).toEqual([])
  })
})

describe('the date picker on Home', () => {
  it('leads Home while a member has dates to pick, and steps back once they have answered them all', async () => {
    // Not shown before the poll is open.
    expect(await getDatePrompt((await getActiveTrip())!, ann.id)).toBeNull()
    await addBlackout(form({ startDate: '2027-06-10', endDate: '', note: 'Alex: Birthday', blocking: 'no' }))
    await makeDateOptions(form({ from: '2027-06-01', to: '2027-06-20', startWeekday: '3', nights: '4' }))
    const trip = (await getActiveTrip())!
    let prompt = (await getDatePrompt(trip, ann.id))!
    expect(prompt).toMatchObject({ answered: 0, total: 3, done: false, top: null })
    expect(prompt.options.map((o) => [o.startDate, o.mine, o.notes.map((n) => n.note)])).toEqual([
      ['2027-06-02', null, []],
      ['2027-06-09', null, ['Alex: Birthday']],
      ['2027-06-16', null, []],
    ])

    as(ann)
    await respondToDate(prompt.options[0].id, 'yes')
    await respondToDate(prompt.options[1].id, 'no')
    prompt = (await getDatePrompt(trip, ann.id))!
    expect(prompt).toMatchObject({ answered: 2, total: 3, done: false })
    await respondToDate(prompt.options[2].id, 'maybe')
    prompt = (await getDatePrompt(trip, ann.id))!
    expect(prompt).toMatchObject({ answered: 3, total: 3, done: true })
    expect(prompt.top).toMatchObject({ startDate: '2027-06-02' })
    // Someone else still has all of theirs to do.
    expect(await getDatePrompt(trip, bob.id)).toMatchObject({ answered: 0, done: false })

    // A new option brings the picker back for Ann.
    as(admin)
    await addDateOptionByHand(form({ startDate: '2027-07-21', endDate: '2027-07-25' }))
    expect(await getDatePrompt(trip, ann.id)).toMatchObject({ answered: 3, total: 4, done: false })

    // Once dates are locked there is nothing to pick.
    await lockDateOption(prompt.options[0].id)
    expect(await getDatePrompt((await getActiveTrip())!, ann.id)).toBeNull()
  })
})

describe('locking', () => {
  it('an admin locks the winner, answers are then refused, and unlocking reopens the poll', async () => {
    await makeDateOptions(form(DEFAULTS))
    const [, o2] = (await getDatePoll(tripId, admin.id)).options

    as(ann)
    expect(await lockDateOption(o2.id)).toEqual({ ok: false, error: 'Admins only' })
    expect(await unlockTripDates()).toEqual({ ok: false, error: 'Admins only' })

    as(admin)
    expect(await lockDateOption(o2.id)).toMatchObject({ ok: true })
    // Locking finishes "Pick dates": the stage moves on, which also stops the poll reminders.
    expect(await getActiveTrip()).toMatchObject({ startDate: o2.startDate, endDate: o2.endDate, stage: 'site' })

    as(ann)
    expect(await respondToDate(o2.id, 'yes')).toEqual({ ok: false, error: 'Dates are already locked' })

    as(admin)
    expect(await unlockTripDates()).toMatchObject({ ok: true })
    expect(await getActiveTrip()).toMatchObject({ startDate: null, endDate: null, stage: 'dates' })
    as(ann)
    expect(await respondToDate(o2.id, 'yes')).toMatchObject({ ok: true })
  })
})

describe('dates to avoid that repeat, and the World Cup', () => {
  it('a yearly date rules out the same window in a later year without being added again', async () => {
    expect(await addBlackout(form({ startDate: '2027-07-30', endDate: '', note: 'Jason: Birthday - kid', yearly: 'yes' }))).toMatchObject({
      ok: true,
      data: expect.stringContaining('Added Jul 30, every year (1 day).'),
    })
    expect((await listBlackouts())[0]).toMatchObject({ startDate: '2027-07-30', yearly: true })
    expect((await blackoutsFor(2028)).map((b) => [b.startDate, b.note])).toEqual([['2028-07-30', 'Jason: Birthday - kid']])
    // Summer 2028, Wednesday to Sunday: Jul 26 - 30 touches the birthday and is left out.
    const made = await generateDateOptions(admin.id, tripId, { from: '2028-07-01', to: '2028-08-10', startWeekday: 3, nights: 4 })
    const { options } = await getDatePoll(tripId, admin.id)
    expect(made).toBeTruthy()
    expect(options.map((o) => o.startDate)).toEqual(['2028-07-05', '2028-07-12', '2028-07-19', '2028-08-02'])
  })

  it('a one-off date stays in its own year', async () => {
    await addBlackout(form({ startDate: '2027-07-10', endDate: '2027-07-20', note: "Mom's 80th" }))
    expect(await blackoutsFor(2027)).toHaveLength(1)
    expect(await blackoutsFor(2028)).toHaveLength(0)
  })

  it('treats the World Cup final weekend as a date to avoid, in World Cup years only', async () => {
    expect(await getWorldCupFinal(2027)).toBeNull()
    expect(await getWorldCupFinal(2026)).toEqual({ startDate: '2026-07-18', endDate: '2026-07-19' })
    // 2030 is a World Cup year whose final weekend is not known until an admin sets it.
    expect(await getWorldCupFinal(2030)).toBeNull()
    expect(await blackoutsFor(2030)).toEqual([])
    await setWorldCupFinal(admin.id, 2030, { startDate: '2030-07-20', endDate: '2030-07-21' })
    expect(await blackoutsFor(2030)).toMatchObject([{ startDate: '2030-07-20', endDate: '2030-07-21', note: 'World Cup final weekend', blocking: true }])
    await generateDateOptions(admin.id, tripId, { from: '2030-07-01', to: '2030-07-31', startWeekday: 3, nights: 4 })
    expect((await getDatePoll(tripId, admin.id)).options.map((o) => o.startDate)).toEqual(['2030-07-03', '2030-07-10', '2030-07-24'])
    await expect(setWorldCupFinal(admin.id, 2027, { startDate: '2027-07-17', endDate: '2027-07-18' })).rejects.toThrow('2027 is not a World Cup year')
  })

  it('tells voters when an option added by hand touches a date to avoid', async () => {
    await addBlackout(form({ startDate: '2027-07-30', endDate: '', note: 'Jason: Birthday - kid', yearly: 'yes' }))
    await addBlackout(form({ startDate: '2027-06-03', endDate: '', note: 'Rufus: Birthday', blocking: 'no', yearly: 'yes' }))
    await addDateOptionByHand(form({ startDate: '2027-07-28', endDate: '2027-08-01' }))
    await addDateOptionByHand(form({ startDate: '2027-06-02', endDate: '2027-06-06' }))
    await changeStage('dates')
    const prompt = await getDatePrompt((await getActiveTrip())!, ann.id)
    expect(prompt!.options.map((o) => [o.startDate, o.conflicts.map((c) => c.note), o.notes.map((n) => n.note)])).toEqual([
      ['2027-06-02', [], ['Rufus: Birthday']],
      ['2027-07-28', ['Jason: Birthday - kid'], []],
    ])
  })
})

describe('a note on an answer', () => {
  let optionId: string
  beforeEach(async () => {
    await makeDateOptions(form(DEFAULTS))
    optionId = (await getDatePoll(tripId, admin.id)).options[0].id
  })
  const option = async (who: Who) => (await getDatePoll(tripId, who.id)).options[0]

  it('goes with an answer, so there must be one first', async () => {
    as(ann)
    expect(await noteOnDate(optionId, 'Could work')).toEqual({ ok: false, error: 'Pick Yes, Maybe or No first, then add your note.' })
    await respondToDate(optionId, 'yes')
    expect(await noteOnDate(optionId, "  Yes, but I'd arrive   Thursday ")).toEqual({ ok: true, data: "Yes, but I'd arrive Thursday" })
    expect(await option(ann)).toMatchObject({ mine: 'yes', myNote: "Yes, but I'd arrive Thursday" })
  })

  it('is shown to everyone with the name and the answer, and stays when the answer changes', async () => {
    as(ann)
    await respondToDate(optionId, 'yes')
    await noteOnDate(optionId, 'Kid has a tournament that Saturday')
    await respondToDate(optionId, 'maybe')
    as(bob)
    const seen = await option(bob)
    expect(seen.myNote).toBeNull()
    expect(seen.notes).toEqual([{ memberId: ann.id, name: 'Ann', status: 'maybe', note: 'Kid has a tournament that Saturday' }])
    // The answer counts are unchanged by a note.
    expect([seen.yes, seen.maybe, seen.no]).toEqual([0, 1, 0])
  })

  it('can be changed and removed, is cut at 200 characters, and is written to the permanent record', async () => {
    as(ann)
    await respondToDate(optionId, 'no')
    expect((await noteOnDate(optionId, 'x'.repeat(300))).ok && (await option(ann)).myNote).toHaveLength(200)
    await noteOnDate(optionId, 'Family wedding')
    expect((await option(ann)).myNote).toBe('Family wedding')
    const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, 'dates.note')).orderBy(desc(auditLog.createdAt)).limit(1)
    expect(entry.details).toMatchObject({ startDate: '2027-06-02', endDate: '2027-06-06', text: 'Family wedding' })
    expect(await noteOnDate(optionId, '   ')).toEqual({ ok: true, data: null })
    expect((await option(ann)).myNote).toBeNull()
    expect((await option(ann)).notes).toEqual([])
  })

  it('cannot be added once the dates are locked, or by someone who is not signed in', async () => {
    as(ann)
    await respondToDate(optionId, 'yes')
    as(admin)
    await lockDateOption(optionId)
    as(ann)
    expect(await noteOnDate(optionId, 'Too late')).toEqual({ ok: false, error: 'Dates are already locked' })
    as(null)
    expect(await noteOnDate(optionId, 'Hello')).toEqual({ ok: false, error: 'Not signed in' })
  })
})
