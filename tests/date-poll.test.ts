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

import { freshDb, seedMember } from './db'
import type { Db } from '@/db'
import { weekday } from '@/lib/dates'
import { createTrip, getActiveTrip, getDatePoll, listBlackouts } from '@/server/trips'
import { getTodos } from '@/server/dashboard'
import { addBlackout, importBlackouts, makeDateOptions } from '@/app/(app)/admin/actions'
import { lockDateOption, respondToDate, unlockTripDates } from '@/app/(app)/dates/actions'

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
      data: 'Added Jul 10 – 12, 2027 (3 days). Windows that touch it will be left out when you generate date options.',
    })
    await makeDateOptions(form(DEFAULTS))
    expect((await getDatePoll(tripId, admin.id)).options).toHaveLength(12)
    // A new blackout does not change options that already exist; it says how many it touches.
    expect(await addBlackout(form({ startDate: '2027-07-04', endDate: '' }))).toEqual({
      ok: true,
      data: 'Added Jul 4, 2027 (1 day). 1 of the 12 current date options touches these dates. Regenerate the options to drop it.',
    })
    expect(await addBlackout(form({ startDate: '2027-09-20', endDate: '2027-09-21' }))).toMatchObject({ ok: true, data: expect.stringContaining('None of the current date options') })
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

  it('only an admin can generate options, and bad input is refused', async () => {
    as(ann)
    expect(await makeDateOptions(form(DEFAULTS))).toEqual({ ok: false, error: 'Admins only' })
    as(admin)
    expect(await makeDateOptions(form({ ...DEFAULTS, from: '2027-09-01' }))).toEqual({ ok: false, error: 'Pick a valid date range' })
    expect(await makeDateOptions(form({ ...DEFAULTS, nights: '0' }))).toEqual({ ok: false, error: 'Check the start day and trip length' })
  })

  it('regenerating needs the confirmation box and clears everyone\'s answers', async () => {
    await makeDateOptions(form(DEFAULTS))
    const first = (await getDatePoll(tripId, admin.id)).options[0]
    as(ann)
    await respondToDate(first.id, 'yes')
    as(admin)
    expect(await makeDateOptions(form(DEFAULTS))).toEqual({
      ok: false,
      error: 'Tick the box to confirm replacing the current options and answers.',
    })
    expect((await getDatePoll(tripId, ann.id)).options[0].yes).toBe(1)
    expect(await makeDateOptions(form({ ...DEFAULTS, confirmReplace: 'on' }))).toMatchObject({ ok: true })
    const after = await getDatePoll(tripId, ann.id)
    expect(after.options.every((o) => o.yes + o.maybe + o.no === 0)).toBe(true)
    expect(after.missing).toHaveLength(3)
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
