import { beforeEach, describe, expect, it } from 'vitest'
import { freshDb, seedMember, seedSite } from './db'
import type { Db } from '@/db'
import {
  addBlackouts,
  chooseSite,
  createTrip,
  generateDateOptions,
  getActiveTrip,
  getAttendance,
  getBackups,
  getDatePoll,
  downvoteSite,
  getDownvotes,
  getVotes,
  removeDownvote,
  removeVote,
  setAttendance,
  setDateResponse,
  setStage,
  voteForSite,
} from '@/server/trips'

let db: Db
beforeEach(async () => {
  db = await freshDb()
})

describe('trips', () => {
  it('active trip skips archived years', async () => {
    const admin = await seedMember(db, { role: 'admin' })
    const t26 = await createTrip(admin.id, 2026)
    await setStage(admin.id, t26.id, 'archive')
    await createTrip(admin.id, 2027)
    expect((await getActiveTrip())?.year).toBe(2027)
  })

  it('date poll respects blackouts and tallies responses', async () => {
    const admin = await seedMember(db, { role: 'admin', name: 'Admin' })
    const a = await seedMember(db, { name: 'Ann' })
    await seedMember(db, { name: 'Bob' })
    const trip = await createTrip(admin.id, 2027)
    await addBlackouts(admin.id, [{ startDate: '2027-07-04', endDate: '2027-07-04' }])
    const n = await generateDateOptions(admin.id, trip.id, { from: '2027-06-01', to: '2027-07-31', startWeekday: 3, nights: 4 })
    expect(n).toMatchObject({ count: 7, added: 7, removed: 0 }) // 8 Wed–Sun windows that end by Jul 31, minus Jun 30 – Jul 4

    const poll = await getDatePoll(trip.id, a.id)
    await setDateResponse(a.id, poll.options[1].id, 'yes')
    await setDateResponse(a.id, poll.options[1].id, 'maybe') // change of mind
    await setDateResponse(admin.id, poll.options[1].id, 'yes')

    const after = await getDatePoll(trip.id, a.id)
    expect(after.options[1]).toMatchObject({ yes: 1, maybe: 1, mine: 'maybe', yesNames: ['Admin'] })
    expect(after.ranked[0].id).toBe(poll.options[1].id)
    expect(after.missing.map((m) => m.name)).toEqual(['Bob'])
  })

  it('caps site votes per member', async () => {
    const m = await seedMember(db)
    const trip = await createTrip(m.id, 2027)
    const sites = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => seedSite(db, { name: `S${i}` })))
    for (const s of sites.slice(0, 5)) await voteForSite(m.id, trip.id, s.id)
    await expect(voteForSite(m.id, trip.id, sites[5].id)).rejects.toThrow(/all 5 votes/)
    await removeVote(m.id, trip.id, sites[0].id)
    await voteForSite(m.id, trip.id, sites[5].id)
    expect(await getVotes(trip.id)).toHaveLength(5)
  })

  it('records the chosen site with ranked backups', async () => {
    const m = await seedMember(db)
    const trip = await createTrip(m.id, 2027)
    const [a, b, c] = await Promise.all(['A', 'B', 'C'].map((name) => seedSite(db, { name })))
    await chooseSite(m.id, trip.id, a.id, [c.id, a.id, b.id])
    expect((await getBackups(trip.id)).map((x) => x.site.name)).toEqual(['C', 'B'])
  })

  it('attendance lists everyone, with unanswered as null', async () => {
    const a = await seedMember(db, { name: 'Ann' })
    await seedMember(db, { name: 'Bob' })
    await seedMember(db, { name: 'Cal', isActive: false })
    const trip = await createTrip(a.id, 2027)
    await setAttendance(a.id, trip.id, 'in')
    expect(await getAttendance(trip.id)).toMatchObject([
      { name: 'Ann', status: 'in' },
      { name: 'Bob', status: null },
    ])
  })
})

describe('voting against a site', () => {
  const setUp = async () => {
    const m = await seedMember(db, { name: 'Ann' })
    const other = await seedMember(db, { name: 'Bo' })
    const trip = await createTrip(m.id, 2027)
    const sites = []
    for (let i = 0; i < 6; i++) sites.push(await seedSite(db, { name: `Lake ${i}` }))
    return { m, other, trip, sites }
  }

  it('needs a reason, keeps it tidy, and shows who said what', async () => {
    const { m, other, trip, sites } = await setUp()
    await expect(downvoteSite(m.id, trip.id, sites[0].id, '   ')).rejects.toThrow(/Say why/)
    await expect(downvoteSite(m.id, trip.id, sites[0].id, 'x'.repeat(201))).rejects.toThrow(/under 200/)
    expect(await getDownvotes(trip.id)).toEqual([])

    await downvoteSite(m.id, trip.id, sites[0].id, '  Too far\n to drive ')
    await downvoteSite(other.id, trip.id, sites[0].id, 'Did it in 2019')
    expect((await getDownvotes(trip.id)).map((v) => [v.name, v.note])).toEqual([
      ['Ann', 'Too far to drive'],
      ['Bo', 'Did it in 2019'],
    ])
    // Voting against again replaces the reason; it never makes a second vote.
    await downvoteSite(m.id, trip.id, sites[0].id, 'Mosquitoes')
    expect((await getDownvotes(trip.id)).filter((v) => v.name === 'Ann').map((v) => v.note)).toEqual(['Mosquitoes'])

    await removeDownvote(m.id, trip.id, sites[0].id)
    expect((await getDownvotes(trip.id)).map((v) => v.name)).toEqual(['Bo'])
  })

  it('is one or the other: a vote against replaces a vote for, and the reverse, leaving other sites alone', async () => {
    const { m, trip, sites } = await setUp()
    await voteForSite(m.id, trip.id, sites[0].id)
    await voteForSite(m.id, trip.id, sites[1].id)

    await downvoteSite(m.id, trip.id, sites[0].id, 'Changed my mind')
    expect((await getVotes(trip.id)).map((v) => v.siteId)).toEqual([sites[1].id])
    expect((await getDownvotes(trip.id)).map((v) => v.siteId)).toEqual([sites[0].id])

    await voteForSite(m.id, trip.id, sites[0].id)
    expect((await getVotes(trip.id)).map((v) => v.siteId).sort()).toEqual([sites[0].id, sites[1].id].sort())
    expect(await getDownvotes(trip.id)).toEqual([])
  })

  it('does not use up votes, and a vote for a site is never counted from a vote against', async () => {
    const { m, trip, sites } = await setUp()
    for (const s of sites.slice(0, 5)) await voteForSite(m.id, trip.id, s.id)
    // All 5 votes used: voting against a sixth site still works.
    await downvoteSite(m.id, trip.id, sites[5].id, 'Permit odds are terrible')
    expect(await getVotes(trip.id)).toHaveLength(5)
    // Voting against one of the five frees that vote for another site.
    await downvoteSite(m.id, trip.id, sites[0].id, 'Too crowded')
    expect(await getVotes(trip.id)).toHaveLength(4)
    await removeDownvote(m.id, trip.id, sites[5].id)
    await voteForSite(m.id, trip.id, sites[5].id)
    expect(await getVotes(trip.id)).toHaveLength(5)
    // The vote for a site that is refused by the limit must not disturb a vote against it.
    await expect(voteForSite(m.id, trip.id, sites[0].id)).rejects.toThrow(/all 5 votes/)
    expect((await getDownvotes(trip.id)).map((v) => v.siteId)).toEqual([sites[0].id])
  })
})
