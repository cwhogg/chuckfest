import { beforeEach, describe, expect, it, vi } from 'vitest'

// The admin Activity screen: who signed in, who answered, site rankings and the log.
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

import { freshDb, seedMember, seedSite } from './db'
import type { Db } from '@/db'
import { auditLog } from '@/db/schema'
import { createTrip, getActiveTrip, setStage } from '@/server/trips'
import { getActivity } from '@/server/activity'
import { makeDateOptions } from '@/app/(app)/admin/actions'
import { respondToDate } from '@/app/(app)/dates/actions'
import { toggleVote } from '@/app/(app)/sites/actions'
import { setMyAttendance } from '@/app/(app)/trip/actions'
import { describeAction } from '@/lib/activity-text'
import { deviceLabel } from '@/lib/device'
import { groupByDay } from '@/lib/activity-feed'

const form = (fields: Record<string, string>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

let db: Db
let admin: Who
let ann: Who
let bob: Who
const as = (who: Who | null) => {
  current = who
}
const signIn = (who: Who, device: string, method = 'a personal link') =>
  db.insert(auditLog).values({ memberId: who.id, action: 'auth.sign_in', details: { method, device } })

beforeEach(async () => {
  db = await freshDb()
  const who = async (name: string, role: 'admin' | 'member'): Promise<Who> => {
    const m = await seedMember(db, { name, role })
    return { id: m.id, name: m.name, email: m.email, role }
  }
  admin = await who('Admin', 'admin')
  ann = await who('Ann', 'member')
  bob = await who('Bob', 'member')
  await createTrip(admin.id, 2027)
  as(admin)
})

describe('the activity screen', () => {
  it('shows who signed in, who answered which dates, the site ranking and who is going', async () => {
    await makeDateOptions(form({ from: '2027-06-01', to: '2027-06-20', startWeekday: '3', nights: '4' }))
    const trip = (await getActiveTrip())!
    const lake = await seedSite(db, { name: 'Lake A' })
    const peak = await seedSite(db, { name: 'Peak B' })
    await setStage(admin.id, trip.id, 'site')

    await signIn(ann, 'iPhone')
    await signIn(admin, 'Automated check')
    let a = await getActivity(trip)
    const [first, second] = a.options
    as(ann)
    await respondToDate(first.id, 'yes')
    await respondToDate(second.id, 'no')
    await respondToDate(second.id, 'maybe') // changed her mind
    await toggleVote(lake.id, true)
    await toggleVote(peak.id, true)
    await setMyAttendance('in')
    as(bob)
    await respondToDate(first.id, 'yes')
    await toggleVote(lake.id, true)
    as(admin)

    a = await getActivity(trip)
    const person = (name: string) => a.people.find((p) => p.name === name)!
    expect(a.counts).toEqual({ members: 3, signedIn: 1, answeredAll: 0, answeredSome: 2, voted: 2, saidGoing: 1 })
    expect(person('Ann')).toMatchObject({ signIns: 1, lastDevice: 'iPhone', answered: 2, votes: ['Lake A', 'Peak B'], going: 'in', hasEmergencyContact: false })
    expect(person('Ann').answers).toEqual({ [first.id]: 'yes', [second.id]: 'maybe' })
    expect(person('Bob')).toMatchObject({ signIns: 0, lastSignIn: null, answered: 1, votes: ['Lake A'], going: null })
    // A scripted check of the site is not counted as the admin signing in.
    expect(person('Admin')).toMatchObject({ signIns: 0, lastSignIn: null, answered: 0 })
    expect(a.options.map((o) => [o.startDate, o.yes, o.maybe, o.no])).toEqual([
      ['2027-06-02', 2, 0, 0],
      ['2027-06-09', 0, 1, 0],
      ['2027-06-16', 0, 0, 0],
    ])
    expect(a.ranking.map((r) => [r.name, r.voters])).toEqual([
      ['Lake A', ['Ann', 'Bob']],
      ['Peak B', ['Ann']],
    ])
  })

  it('lists people by who was active most recently, and the feed newest first by day', async () => {
    await makeDateOptions(form({ from: '2027-06-01', to: '2027-06-20', startWeekday: '3', nights: '4' }))
    const trip = (await getActiveTrip())!
    const [first] = (await getActivity(trip)).options
    const at = (iso: string) => new Date(iso)
    const log = (who: Who, action: string, details: Record<string, unknown>, when: string) => db.insert(auditLog).values({ memberId: who.id, action, details, createdAt: at(when) })
    const cara = await seedMember(db, { name: 'Cara', role: 'member' })
    await db.delete(auditLog)
    await log(bob, 'auth.sign_in', { method: 'a sign-in email', device: 'iPhone' }, '2026-12-07T18:00:00Z')
    await log(ann, 'dates.answer', { startDate: first.startDate, endDate: first.endDate, status: 'yes' }, '2026-12-08T20:00:00Z')
    await log(bob, 'dates.answer', { startDate: first.startDate, endDate: first.endDate, status: 'no' }, '2026-12-09T01:30:00Z')
    // Neither of these is the admin using the app: one was done for them from chat, one is a scripted check.
    await log(admin, 'blackouts.add', { count: 2, note: 'Entered for the admin from chat, Dec 8 2026' }, '2026-12-09T02:00:00Z')
    await log(admin, 'auth.sign_in', { method: 'a personal link', device: 'Automated check' }, '2026-12-09T03:00:00Z')

    const a = await getActivity(trip)
    expect(a.people.map((p) => p.name)).toEqual(['Bob', 'Ann', 'Admin', 'Cara'])
    expect(a.people[0].lastActive).toEqual({ at: at('2026-12-09T01:30:00Z'), what: 'Answered No for Jun 2 – 6' })
    expect(a.people.find((p) => p.id === admin.id)!.lastActive).toBeNull()
    expect(a.people.find((p) => p.id === cara.id)!.lastActive).toBeNull()
    expect(a.entries.map((e) => e.at.toISOString())).toEqual(['2026-12-09T02:00:00.000Z', '2026-12-09T01:30:00.000Z', '2026-12-08T20:00:00.000Z', '2026-12-07T18:00:00.000Z'])

    // Days are Pacific days: 1:30 am UTC on the 9th is still the evening of the 8th.
    const days = groupByDay(a.entries, at('2026-12-09T04:00:00Z'))
    expect(days.map((d) => [d.label, d.entries.length])).toEqual([
      ['Today, Tuesday, December 8', 3],
      ['Yesterday, Monday, December 7', 1],
    ])
    expect(groupByDay([{ at: at('2025-10-18T16:00:00Z') }], at('2026-12-09T04:00:00Z'))[0].label).toBe('Saturday, October 18, 2025')
    expect(groupByDay([{ at: at('2026-10-18T16:00:00Z') }], at('2026-12-09T04:00:00Z'))[0].label).toBe('Sunday, October 18')
    expect(groupByDay([])).toEqual([])
  })

  it('logs every answer, vote and attendance change, including changes of mind', async () => {
    await makeDateOptions(form({ from: '2027-06-01', to: '2027-06-20', startWeekday: '3', nights: '4' }))
    const trip = (await getActiveTrip())!
    const lake = await seedSite(db, { name: 'Lake A' })
    await setStage(admin.id, trip.id, 'site')
    const [first] = (await getActivity(trip)).options
    await signIn(admin, 'Automated check')
    as(ann)
    await respondToDate(first.id, 'no')
    await respondToDate(first.id, 'yes')
    await toggleVote(lake.id, true)
    await toggleVote(lake.id, false)
    await setMyAttendance('maybe')
    as(admin)

    const annsLog = await getActivity(trip, { memberId: ann.id })
    expect(annsLog.entries.map((e) => e.what).reverse()).toEqual([
      'Answered No for Jun 2 – 6',
      'Answered Yes for Jun 2 – 6',
      'Voted for Lake A',
      'Took back their vote for Lake A',
      'Said maybe',
    ])
    expect(annsLog.entries.every((e) => e.who === 'Ann')).toBe(true)

    // Scripted checks are hidden unless asked for.
    const everyone = await getActivity(trip)
    expect(everyone.entries.some((e) => e.automated)).toBe(false)
    expect(everyone.hiddenChecks).toBe(1)
    const withChecks = await getActivity(trip, { includeChecks: true })
    expect(withChecks.entries.filter((e) => e.automated).map((e) => e.what)).toEqual(['Signed in with a personal link by an automated check'])
    expect(withChecks.hiddenChecks).toBe(0)
    // Changes made for an admin from chat are marked as such.
    await db.insert(auditLog).values({ memberId: admin.id, action: 'blackouts.add', details: { count: 7, note: 'Entered for the admin from chat, Dec 8 2026' } })
    expect((await getActivity(trip)).entries[0].what).toBe('Added 7 blackout date entries (done for you by Claude)')
    // What admins did is in the same log.
    expect(everyone.entries.map((e) => e.what)).toEqual(expect.arrayContaining(['Moved the stage to "Pick site"', 'Built the date options: 3 options', 'Started the trip year']))
  })

  it('leaves tests of the site off the feed, but keeps them in the log', async () => {
    const trip = await getActiveTrip()
    // What a person did, what a scripted browser did, and a test that was labelled afterwards.
    await db.insert(auditLog).values([
      { memberId: ann.id, action: 'dates.note', details: { startDate: '2027-06-02', endDate: '2027-06-06', text: 'Real note' } },
      { memberId: admin.id, action: 'dates.note', details: { startDate: '2027-08-25', endDate: '2027-08-29', text: 'Browser test note', note: 'browser test' } },
      { memberId: admin.id, action: 'supplies.add', details: { kind: 'gear', name: 'Test stove', automated: true } },
      { memberId: admin.id, action: 'blackouts.edit', details: { startDate: '2027-07-10', endDate: '2027-07-20', note: 'Reworded from chat, done for the admin by Claude' } },
    ])
    const feed = await getActivity(trip)
    const whats = feed.entries.map((e) => e.what)
    expect(whats).toContain('Added a note on Jun 2 – 6: "Real note"')
    expect(whats.some((w) => w.includes('Browser test note'))).toBe(false)
    expect(whats.some((w) => w.includes('Test stove'))).toBe(false)
    // Something done for an admin from chat is a real change and stays.
    expect(whats).toContain('Reworded the reason for the date to avoid on Jul 10 – 20 (done for you by Claude)')
    expect(feed.hiddenChecks).toBe(2)

    const all = await getActivity(trip, { includeChecks: true })
    expect(all.entries.map((e) => e.what)).toEqual(
      expect.arrayContaining(['Added a note on Aug 25 – 29: "Browser test note" (a test by Claude, undone straight away)', 'Added Test stove to the shared gear list (an automated test)']),
    )
    expect(all.hiddenChecks).toBe(0)
    // A test never counts as the person's own latest activity.
    expect(feed.people.find((p) => p.id === admin.id)?.lastActive?.what ?? '').not.toMatch(/test/i)
  })

  it('describes log entries in plain words', () => {
    expect(describeAction('auth.sign_in', { method: 'a sign-in email', device: 'iPhone' })).toBe('Signed in with a sign-in email on an iPhone')
    expect(describeAction('auth.sign_in', { method: 'a link in an email', device: 'Mac' })).toBe('Signed in with a link in an email on a Mac')
    expect(describeAction('auth.sign_in', { method: '', device: 'Unknown device' })).toBe('Signed in')
    expect(describeAction('sites.downvote', { siteName: 'Ediza Lake', note: 'Too far' })).toBe('Voted against Ediza Lake: "Too far"')
    expect(describeAction('sites.downvote', { siteName: 'Ediza Lake', removed: true })).toBe('Took back their vote against Ediza Lake')
    expect(describeAction('dates.remove_option', { startDate: '2027-07-07', endDate: '2027-07-11', answers: 2 })).toBe('Removed the date option Jul 7 – 11, with 2 answers')
    expect(describeAction('trip.settings', { datePollDeadline: '2026-12-31' })).toBe('Set the date poll deadline to 2026-12-31')
    expect(describeAction('blackouts.add', { count: 7 })).toBe('Added 7 blackout date entries')
    expect(describeAction('blackouts.add', { count: 1 })).toBe('Added 1 blackout date entry')
    expect(describeAction('something.new_here', {})).toBe('something new here')
  })

  it('names devices from the browser', () => {
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1')).toBe('iPhone')
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36')).toBe('Mac')
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36')).toBe('Android phone')
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36')).toBe('Windows PC')
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 HeadlessChrome/131.0.0.0 Safari/537.36')).toBe('Automated check')
    expect(deviceLabel('curl/8.1.2')).toBe('Automated check')
    expect(deviceLabel(null)).toBe('Unknown device')
  })
})
