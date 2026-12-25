import { beforeEach, describe, expect, it, vi } from 'vitest'

const sent: { channel: string; to: string; kind: string; dedupeKey: string; subject?: string; text?: string; html?: string }[] = []
vi.mock('@/server/notify', () => ({
  sendEmail: vi.fn(async (m) => {
    sent.push({ channel: 'email', to: m.to, kind: m.kind, dedupeKey: m.dedupeKey, subject: m.subject, text: m.text, html: m.html })
    return { status: 'sent' }
  }),
  sendSms: vi.fn(async (m) => {
    sent.push({ channel: 'sms', to: m.to, kind: m.kind, dedupeKey: m.dedupeKey })
    return { status: 'sent' }
  }),
}))

import { freshDb, seedMember, seedSite } from './db'
import type { Db } from '@/db'
import { notifications } from '@/db/schema'
import { describeDelivery, runScheduledJobs, datedButUndecided, datedMembers, sendFirmNoAsk, sendGoingAsk, sendGoingChase, sendPollInvites, sendSitesAsk, sendSitesKickoff, sendTentativeDates, setEmailCopies, silentMembers, wantsEmailCopies } from '@/server/jobs'
import { firmNoAsk, goingAsk, goingChase, longRange, sitesAsk, sitesKickoff, tentativeDates, pollInvite, pollNudge } from '@/emails/messages'
import { addAttempt, syncPermitWindows, getPermitPlan } from '@/server/permits'
import { setAttendance, chooseSite, createTrip, generateDateOptions, getActiveTrip, getDatePoll, getTentativeDates, lockDates, removeDateOption, setDateResponse, setStage, updateTripSettings } from '@/server/trips'

let db: Db
beforeEach(async () => {
  db = await freshDb()
  sent.length = 0
})

describe('permit alarms', () => {
  it('alerts admins and slot holders at 3 days, 1 day and 15 minutes', async () => {
    const admin = await seedMember(db, { role: 'admin', email: 'admin@x.com', phone: '+15555550100' })
    const vol = await seedMember(db, { email: 'vol@x.com' })
    await seedMember(db, { email: 'other@x.com' })
    const site = await seedSite(db, { name: 'Ediza Lake', permitAdvanceDays: 182 })
    const trip = await createTrip(admin.id, 2027)
    await lockDates(admin.id, trip.id, null, { startDate: '2027-07-14', endDate: '2027-07-18' })
    await chooseSite(admin.id, trip.id, site.id)
    await syncPermitWindows(admin.id, trip.id)
    const plan = await getPermitPlan(trip.id)
    await addAttempt(admin.id, plan.windows[0].window.id, vol.id)
    // Opens 2027-01-13 07:00 PST = 15:00Z

    await runScheduledJobs(new Date('2027-01-09T15:00:00Z')) // 4 days out: nothing
    expect(sent).toHaveLength(0)

    await runScheduledJobs(new Date('2027-01-10T15:02:00Z')) // 3-day alarm
    expect(sent.map((s) => `${s.channel}:${s.to}`).sort()).toEqual(['email:admin@x.com', 'email:vol@x.com', 'sms:+15555550100'])

    sent.length = 0
    await runScheduledJobs(new Date('2027-01-13T14:46:00Z')) // 15-minute alarm (1-day already past its 6h grace)
    expect(sent.filter((s) => s.channel === 'email').map((s) => s.dedupeKey).every((k) => k.includes(':15:'))).toBe(true)
    expect(sent.filter((s) => s.channel === 'email')).toHaveLength(2)
  })
})

describe('poll nudges', () => {
  it('nudges only members who have not answered, at 9am Pacific 3 days before the deadline', async () => {
    const admin = await seedMember(db, { role: 'admin', email: 'a@x.com' })
    const done = await seedMember(db, { email: 'done@x.com' })
    await seedMember(db, { email: 'late@x.com' })
    const trip = await createTrip(admin.id, 2027)
    await setStage(admin.id, trip.id, 'dates')
    await updateTripSettings(admin.id, trip.id, { datePollDeadline: '2027-03-10' })
    await generateDateOptions(admin.id, trip.id, { from: '2027-06-01', to: '2027-06-30', startWeekday: 3, nights: 4 })
    const poll = await getDatePoll(trip.id, done.id)
    for (const option of poll.options) await setDateResponse(done.id, option.id, 'yes') // answered every window
    const partial = await seedMember(db, { email: 'partial@x.com' })
    await setDateResponse(partial.id, poll.options[0].id, 'yes') // answered only one: still reminded

    await runScheduledJobs(new Date('2027-03-07T17:05:00Z')) // 09:05 PST on Mar 7
    expect(sent.map((s) => s.to).sort()).toEqual(['a@x.com', 'late@x.com', 'partial@x.com'])
  })
})

describe('the date invitation', () => {
  it('asks only people who still owe an answer to update their status, and opens the landing page signed in', async () => {
    const admin = await seedMember(db, { role: 'admin', email: 'a@x.com' })
    const done = await seedMember(db, { email: 'done@x.com' })
    await seedMember(db, { email: 'new@x.com' })
    const trip = await createTrip(admin.id, 2027)
    await setStage(admin.id, trip.id, 'dates')
    await updateTripSettings(admin.id, trip.id, { datePollDeadline: '2026-12-31' })
    await generateDateOptions(admin.id, trip.id, { from: '2027-06-01', to: '2027-06-30', startWeekday: 3, nights: 4 })
    for (const option of (await getDatePoll(trip.id, done.id)).options) await setDateResponse(done.id, option.id, 'yes')

    expect(await sendPollInvites('dates', { onlyMissing: true })).toMatchObject({ people: 2, reached: 2 })
    expect(sent.map((s) => s.to).sort()).toEqual(['a@x.com', 'new@x.com'])
    const mail = sent.find((s) => s.to === 'new@x.com')!
    expect(mail.subject).toBe('Chuckfest 2027: Update your status!')
    expect(mail.text).toContain("It's time to pick a date for Chuckfest 2027. If you think you might be able to go, please mark your availability! It takes about 30 seconds.")
    expect(mail.text).toContain('Update Status: ')
    expect(mail.html).toContain('>Update Status</a>')
    // The button is a sign-in link that lands on the landing page, not straight on the poll.
    const link = new URL(mail.text!.split('Update Status: ')[1])
    expect(link.pathname).toBe('/api/auth/email-link')
    expect(link.searchParams.get('next')).toBe('/hello')
  })

  it('says "Use this one" in the subject when the same person was sent the invitation in the last day', async () => {
    const admin = await seedMember(db, { role: 'admin', email: 'a@x.com' })
    const again = await seedMember(db, { email: 'again@x.com' })
    const trip = await createTrip(admin.id, 2027)
    await setStage(admin.id, trip.id, 'dates')
    await generateDateOptions(admin.id, trip.id, { from: '2027-06-01', to: '2027-06-30', startWeekday: 3, nights: 4 })
    // One was sent an invitation a few minutes ago; one a week ago, which is a reminder and not a correction.
    await db.insert(notifications).values([
      { kind: 'invite_dates', dedupeKey: 'earlier-1', memberId: again.id, recipient: 'again@x.com', channel: 'email', subject: 'old', status: 'sent' },
      { kind: 'invite_dates', dedupeKey: 'earlier-2', memberId: admin.id, recipient: 'a@x.com', channel: 'email', subject: 'old', status: 'sent', createdAt: new Date(Date.now() - 7 * 86_400_000) },
    ])
    await sendPollInvites('dates', { onlyMissing: true })
    expect(sent.find((s) => s.to === 'again@x.com')!.subject).toBe('Use this one: Chuckfest 2027: Update your status!')
    expect(sent.find((s) => s.to === 'a@x.com')!.subject).toBe('Chuckfest 2027: Update your status!')
    // Only the subject changes; the heading inside the email does not.
    expect(sent.find((s) => s.to === 'again@x.com')!.html).toContain('>Chuckfest 2027: Update your status!</h1>')
  })

  it('leaves the site and attendance invitations as they were, with a readable deadline', () => {
    expect(pollInvite('sites', 2027, '2027-01-31', 'https://x/y').text).toBe("It's time to vote on where we go by Sun Jan 31. It takes about a minute.\n\nVote on sites: https://x/y")
    expect(pollNudge('dates', 2027, '2026-12-31', 'https://x/y').subject).toBe('Reminder: mark which summer dates work for you by Thu Dec 31')
  })
})

describe('copies for an admin', () => {
  const setUp = async () => {
    const chris = await seedMember(db, { name: 'Chris', role: 'admin', email: 'chris@x.com' })
    const jason = await seedMember(db, { name: 'Jason', role: 'admin', email: 'jason@x.com' })
    const ann = await seedMember(db, { name: 'Ann', email: 'ann@x.com' })
    const trip = await createTrip(chris.id, 2027)
    await setStage(chris.id, trip.id, 'dates')
    await generateDateOptions(chris.id, trip.id, { from: '2027-06-01', to: '2027-06-30', startWeekday: 3, nights: 4 })
    // The two admins have answered everything, so a reminder goes to Ann alone.
    for (const who of [chris, jason]) for (const option of (await getDatePoll(trip.id, who.id)).options) await setDateResponse(who.id, option.id, 'yes')
    return { chris, jason, ann }
  }

  it('sends an admin who asked for copies the same email, with their own link and a note of who got it', async () => {
    const { chris } = await setUp()
    expect(await wantsEmailCopies(chris.id)).toBe(false)
    await setEmailCopies(chris.id, true)
    expect(await wantsEmailCopies(chris.id)).toBe(true)

    const summary = await sendPollInvites('dates', { onlyMissing: true })
    expect(summary).toMatchObject({ people: 1, reached: 1, copies: 1 })
    expect(describeDelivery(summary)).toBe('Sent to 1 of 1 member. A copy went to 1 admin.')
    expect(sent.map((s) => [s.to, s.kind])).toEqual([
      ['ann@x.com', 'invite_dates'],
      ['chris@x.com', 'copy_invite_dates'],
    ])
    const [real, copy] = sent
    expect(copy.subject).toBe(real.subject)
    expect(copy.text).toContain('Admin copy. This email was just sent to 1 member: Ann. The button in this copy is your own sign-in link.')
    // Each link signs in the person it was sent to: the copy never carries a member's link.
    const who = (text: string) => new URL(text.split('Update Status: ')[1].split('\n')[0]).searchParams.get('m')
    expect(who(copy.text!)).toBe(chris.id)
    expect(who(real.text!)).not.toBe(chris.id)
  })

  it('sends no copy to an admin who did not ask, who is a recipient anyway, or when nothing was sent', async () => {
    const { chris, jason, ann } = await setUp()
    await sendPollInvites('dates', { onlyMissing: true })
    expect(sent.map((s) => s.to)).toEqual(['ann@x.com'])

    sent.length = 0
    await setEmailCopies(chris.id, true)
    await setEmailCopies(jason.id, true)
    await setEmailCopies(jason.id, false)
    // Everyone is invited: Chris is a recipient, so he gets the real one and no second copy.
    await sendPollInvites('dates')
    expect(sent.filter((s) => s.to === 'chris@x.com').map((s) => s.kind)).toEqual(['invite_dates'])
    expect(sent.some((s) => s.kind.startsWith('copy_'))).toBe(false)

    sent.length = 0
    for (const option of (await getDatePoll((await getActiveTrip())!.id, ann.id)).options) await setDateResponse(ann.id, option.id, 'no')
    expect(await sendPollInvites('dates', { onlyMissing: true })).toMatchObject({ people: 0, copies: 0 })
    expect(sent).toEqual([])
  })
})

describe('the "are you going?" email', () => {
  const setUp = async () => {
    const chris = await seedMember(db, { name: 'Chris', role: 'admin', email: 'chris@x.com' })
    const dated = await seedMember(db, { name: 'Dee', email: 'dated@x.com' })
    const going = await seedMember(db, { name: 'Gus', email: 'going@x.com' })
    const zed = await seedMember(db, { name: 'Zed', email: 'zed@x.com' })
    const amy = await seedMember(db, { name: 'Amy', email: 'amy@x.com' })
    await seedMember(db, { name: 'Gone', email: 'gone@x.com', isActive: false })
    const trip = await createTrip(chris.id, 2027)
    await setStage(chris.id, trip.id, 'dates')
    await updateTripSettings(chris.id, trip.id, { datePollDeadline: '2026-12-31' })
    await generateDateOptions(chris.id, trip.id, { from: '2027-06-01', to: '2027-06-30', startWeekday: 3, nights: 4 })
    const options = (await getDatePoll(trip.id, chris.id)).options
    for (const option of options) await setDateResponse(chris.id, option.id, 'yes')
    await setDateResponse(dated.id, options[0].id, 'maybe') // one date is enough to count as heard from
    await setAttendance(going.id, trip.id, 'maybe') // so is an answer to "are you going?"
    return { chris, trip, amy, zed, dated, going }
  }

  it('goes only to active members who have entered nothing, with the agreed wording and a link to Home', async () => {
    const { trip, amy } = await setUp()
    expect((await silentMembers(trip.id)).map((m) => m.name)).toEqual(['Amy', 'Zed'])

    const summary = await sendGoingAsk()
    expect(summary).toMatchObject({ people: 2, reached: 2, copies: 0 })
    expect(sent.map((s) => [s.to, s.kind])).toEqual([
      ['amy@x.com', 'ask_going'],
      ['zed@x.com', 'ask_going'],
    ])
    const mail = sent[0]
    expect(mail.subject).toBe('Chuckfest 2027: Please tell us if you are going!')
    expect(mail.html).toContain('>Chuckfest 2027: Please tell us if you are going!</h1>')
    expect(mail.text).toBe(
      [
        "We're picking dates for Chuckfest 2027 and we haven't heard from you yet.",
        'One tap is all we need to start: Yes, Maybe or No. "Maybe" is a perfectly good answer!',
        'If you have 30 more seconds, mark a date that works or does not work for you too. The date poll closes Thu Dec 31.',
        `Tell us if you're going: ${mail.text!.split("Tell us if you're going: ")[1]}`,
      ].join('\n\n'),
    )
    // The button signs in the person it was sent to and opens Home, where "Are you going?" is first.
    const link = new URL(mail.text!.split("Tell us if you're going: ")[1])
    expect(link.pathname).toBe('/api/auth/email-link')
    expect(link.searchParams.get('next')).toBe('/')
    expect(link.searchParams.get('m')).toBe(amy.id)
  })

  it('copies an admin who asked, and leaves out anyone who has answered since', async () => {
    const { chris, trip, zed } = await setUp()
    await setEmailCopies(chris.id, true)
    await setAttendance(zed.id, trip.id, 'out')

    const summary = await sendGoingAsk()
    expect(describeDelivery(summary)).toBe('Sent to 1 of 1 member. A copy went to 1 admin.')
    expect(sent.map((s) => [s.to, s.kind])).toEqual([
      ['amy@x.com', 'ask_going'],
      ['chris@x.com', 'copy_ask_going'],
    ])
    expect(sent[1].text).toContain('Admin copy. This email was just sent to 1 member: Amy. The button in this copy is your own sign-in link.')
    expect(new URL(sent[1].text!.split("Tell us if you're going: ")[1].split('\n')[0]).searchParams.get('m')).toBe(chris.id)
  })

  it('sends nothing, and no copy, when everyone has entered something', async () => {
    const { chris, trip, amy, zed } = await setUp()
    await setEmailCopies(chris.id, true)
    for (const who of [amy, zed]) await setAttendance(who.id, trip.id, 'in')
    expect(await sendGoingAsk()).toMatchObject({ people: 0, copies: 0 })
    expect(sent).toEqual([])
  })

  it('drops the closing line when the date poll has no deadline', () => {
    expect(goingAsk(2027, null, 'https://x/y').text).toContain('mark a date that works or does not work for you too.\n\nTell us')
  })
})

describe('the chase for people who picked dates but never said if they are going', () => {
  it('goes only to them, with a link to Home and a copy for an admin who asked', async () => {
    const chris = await seedMember(db, { name: 'Chris', role: 'admin', email: 'chris@x.com' })
    const dee = await seedMember(db, { name: 'Dee', email: 'dee@x.com' })
    const both = await seedMember(db, { name: 'Bo', email: 'both@x.com' })
    const onlyGoing = await seedMember(db, { name: 'Gus', email: 'gus@x.com' })
    await seedMember(db, { name: 'Quiet', email: 'quiet@x.com' })
    const trip = await createTrip(chris.id, 2027)
    await setStage(chris.id, trip.id, 'dates')
    await generateDateOptions(chris.id, trip.id, { from: '2027-06-01', to: '2027-06-30', startWeekday: 3, nights: 4 })
    const options = (await getDatePoll(trip.id, chris.id)).options
    for (const who of [chris, both]) {
      await setDateResponse(who.id, options[0].id, 'yes')
      await setAttendance(who.id, trip.id, 'in')
    }
    await setDateResponse(dee.id, options[0].id, 'no') // any date answer counts, even a no
    await setAttendance(onlyGoing.id, trip.id, 'maybe')
    await setEmailCopies(chris.id, true)

    expect((await datedButUndecided(trip.id)).map((m) => m.name)).toEqual(['Dee'])
    // The two groups never overlap: the quiet one gets the plain ask, not this.
    expect((await silentMembers(trip.id)).map((m) => m.name)).toEqual(['Quiet'])

    const summary = await sendGoingChase()
    expect(describeDelivery(summary)).toBe('Sent to 1 of 1 member. A copy went to 1 admin.')
    expect(sent.map((s) => [s.to, s.kind])).toEqual([
      ['dee@x.com', 'chase_going'],
      ['chris@x.com', 'copy_chase_going'],
    ])
    const mail = sent[0]
    expect(mail.subject).toBe('Chuckfest 2027: you picked dates, but are you coming?')
    expect(mail.html).toContain(">Fine, I&#39;ll answer</a>")
    const link = new URL(mail.text!.split("Fine, I'll answer: ")[1])
    expect(link.searchParams.get('next')).toBe('/')
    expect(link.searchParams.get('m')).toBe(dee.id)

    // Once Dee answers, there is nobody left to chase.
    sent.length = 0
    await setAttendance(dee.id, trip.id, 'out')
    expect(await sendGoingChase()).toMatchObject({ people: 0, copies: 0 })
    expect(sent).toEqual([])
  })

  it('reads as written', () => {
    expect(goingChase(2027, 'https://x/y').text).toBe(
      [
        'You told us which dates work for you. Thank you. Then you left without answering the bigger question: are you going?',
        "It's three buttons: Yes, Maybe or No. You already did the hard part, so skipping the easy part is a bold choice.",
        "We'd assume nobody rates dates for a trip they plan to miss, but we've met you. One tap and we'll stop asking.",
        "Fine, I'll answer: https://x/y",
      ].join('\n\n'),
    )
  })
})

describe('the "look at the sites" email', () => {
  it('goes to everyone who has picked dates, with a link to Sites, and stops once the site is chosen', async () => {
    const chris = await seedMember(db, { name: 'Chris', role: 'admin', email: 'chris@x.com' })
    const dee = await seedMember(db, { name: 'Dee', email: 'dee@x.com' })
    await seedMember(db, { name: 'Quiet', email: 'quiet@x.com' })
    const gus = await seedMember(db, { name: 'Gus', email: 'gus@x.com' })
    const site = await seedSite(db, { name: 'Ediza Lake' })
    const trip = await createTrip(chris.id, 2027)
    await setStage(chris.id, trip.id, 'dates')
    await generateDateOptions(chris.id, trip.id, { from: '2027-06-01', to: '2027-06-30', startWeekday: 3, nights: 4 })
    const options = (await getDatePoll(trip.id, chris.id)).options
    await setDateResponse(chris.id, options[0].id, 'yes')
    await setDateResponse(dee.id, options[0].id, 'no')
    await setAttendance(gus.id, trip.id, 'in') // said he is going, but has not picked dates
    await setEmailCopies(chris.id, true)

    expect((await datedMembers(trip.id)).map((m) => m.name)).toEqual(['Chris', 'Dee'])
    const summary = await sendSitesAsk()
    // Chris is a recipient, so he gets the real one and no second copy.
    expect(summary).toMatchObject({ people: 2, reached: 2, copies: 0 })
    expect(sent.map((s) => [s.to, s.kind])).toEqual([
      ['chris@x.com', 'ask_sites'],
      ['dee@x.com', 'ask_sites'],
    ])
    const mail = sent[1]
    expect(mail.subject).toBe('Chuckfest 2027: Help pick where we go')
    const link = new URL(mail.text!.split('Look at the sites: ')[1])
    expect(link.searchParams.get('next')).toBe('/sites')
    expect(link.searchParams.get('m')).toBe(dee.id)

    sent.length = 0
    await chooseSite(chris.id, trip.id, site.id)
    await expect(sendSitesAsk()).rejects.toThrow(/already been chosen/)
    expect(sent).toEqual([])
  })

  it('reads as written, with the number of votes each member gets', () => {
    expect(sitesAsk(2027, 5, 'https://x/y').text).toBe(
      [
        'Thanks for picking dates. Next question: where should we go?',
        'Have a look at the sites and vote for the ones you like. You get up to 5 votes and can change them any time.',
        'Not keen on a site? You can now vote against it, with a note saying why. And if a great spot is missing, use "Suggest a hike" at the top of the Sites page to add it.',
        'Look at the sites: https://x/y',
      ].join('\n\n'),
    )
  })
})

describe('the "tentative dates, last chance to vote" email', () => {
  async function poll() {
    const chris = await seedMember(db, { name: 'Chris', role: 'admin', email: 'chris@x.com' })
    const dee = await seedMember(db, { name: 'Dee', email: 'dee@x.com' })
    const gus = await seedMember(db, { name: 'Gus', email: 'gus@x.com' })
    const quiet = await seedMember(db, { name: 'Quiet', email: 'quiet@x.com' })
    await seedMember(db, { name: 'Left', email: 'left@x.com', isActive: false })
    const trip = await createTrip(chris.id, 2027)
    await setStage(chris.id, trip.id, 'dates')
    await updateTripSettings(chris.id, trip.id, { datePollDeadline: '2026-12-31' })
    await generateDateOptions(chris.id, trip.id, { from: '2027-06-01', to: '2027-06-30', startWeekday: 3, nights: 4 })
    const options = (await getDatePoll(trip.id, chris.id)).options
    const june16 = options.find((o) => o.startDate === '2027-06-16')!
    await setDateResponse(chris.id, june16.id, 'yes')
    await setDateResponse(dee.id, june16.id, 'no')
    await setDateResponse(gus.id, june16.id, 'maybe')
    await setDateResponse(quiet.id, options[0].id, 'yes') // answered another window, not this one
    return { chris, dee, gus, quiet, trip, options, june16 }
  }

  it('goes to every active member, and tells each what they answered for those dates', async () => {
    const { chris, dee, trip, june16 } = await poll()
    const summary = await sendTentativeDates(chris.id, june16.id, new Date('2026-12-24T20:00:00Z'))
    expect(summary).toMatchObject({ people: 4, reached: 4, copies: 0 })
    expect(sent.map((s) => [s.to, s.kind])).toEqual([
      ['chris@x.com', 'tentative_dates'],
      ['dee@x.com', 'tentative_dates'],
      ['gus@x.com', 'tentative_dates'],
      ['quiet@x.com', 'tentative_dates'],
    ])
    for (const mail of sent) {
      expect(mail.subject).toBe('Chuckfest 2027: Tentative dates are June 16–20. Last chance to vote!')
      expect(mail.text).toContain('The tentative dates for Chuckfest 2027 are Wednesday, June 16 to Sunday, June 20.')
      expect(mail.text).toContain('This is the last chance to vote. The date poll closes Thu Dec 31, and then we lock the dates.')
    }
    const said = (to: string) => sent.find((s) => s.to === to)!.text!
    expect(said('chris@x.com')).toContain('You said Yes to these dates')
    expect(said('dee@x.com')).toContain("You said these dates don't work for you")
    expect(said('gus@x.com')).toContain('You said Maybe to these dates')
    expect(said('quiet@x.com')).toContain("You haven't answered for these dates yet")
    // Nobody else's answer or name is in anyone's email.
    for (const mail of sent) for (const name of ['Chris', 'Dee', 'Gus', 'Quiet']) expect(mail.text).not.toContain(name)

    const link = new URL(said('dee@x.com').split('Vote on the dates: ')[1])
    expect(link.searchParams.get('next')).toBe('/dates')
    expect(link.searchParams.get('m')).toBe(dee.id)
    // The window is remembered, so the Dates page can mark it.
    expect((await getTentativeDates(trip.id))?.id).toBe(june16.id)
  })

  it('leaves out a deadline that has passed, forgets a window that is removed, and stops once dates are locked', async () => {
    const { chris, trip, options, june16 } = await poll()
    await sendTentativeDates(chris.id, june16.id, new Date('2027-01-02T20:00:00Z'))
    expect(sent[0].text).toContain('This is the last chance to vote. After this we lock the dates.')
    expect(sent[0].text).not.toContain('Dec 31')

    await expect(sendTentativeDates(chris.id, 'no-such-option')).rejects.toThrow(/Unknown date option/)
    await removeDateOption(chris.id, trip.id, june16.id)
    expect(await getTentativeDates(trip.id)).toBeNull()

    sent.length = 0
    await lockDates(chris.id, trip.id, options[0].id)
    await expect(sendTentativeDates(chris.id, options[0].id)).rejects.toThrow(/already locked/)
    expect(sent).toEqual([])
  })

  it('reads as written', () => {
    const mail = tentativeDates({ year: 2027, dates: { startDate: '2027-06-16', endDate: '2027-06-20' }, deadline: '2026-12-31', mine: null, url: 'https://x/y?next=/dates' })
    expect(mail.text).toBe(
      [
        'The tentative dates for Chuckfest 2027 are Wednesday, June 16 to Sunday, June 20.',
        'This is the last chance to vote. The date poll closes Thu Dec 31, and then we lock the dates.',
        "You haven't answered for these dates yet. It takes one tap: Yes, Maybe or No.",
        'Vote on the dates: https://x/y?next=/dates',
      ].join('\n\n'),
    )
    expect(mail.push).toEqual({ title: 'Tentative dates: June 16–20', body: 'Last chance to vote: the date poll closes Thu Dec 31.', path: '/dates' })
    expect(longRange({ startDate: '2027-06-30', endDate: '2027-07-04' })).toBe('June 30 – July 4')
  })
})

describe('the site selection kickoff email', () => {
  it('goes to every active member with the tentative dates, a link to Sites, and stops once the site is chosen', async () => {
    const chris = await seedMember(db, { name: 'Chris', role: 'admin', email: 'chris@x.com' })
    const dee = await seedMember(db, { name: 'Dee', email: 'dee@x.com' })
    await seedMember(db, { name: 'Left', email: 'left@x.com', isActive: false })
    const trip = await createTrip(chris.id, 2027)
    await setStage(chris.id, trip.id, 'dates')
    await expect(sendSitesKickoff()).rejects.toThrow(/no sites/)
    const site = await seedSite(db, { name: 'Ediza Lake' })
    await seedSite(db, { name: 'Young Lakes' })
    await seedSite(db, { name: 'Gone Lake', status: 'archived' })
    await generateDateOptions(chris.id, trip.id, { from: '2027-06-01', to: '2027-06-30', startWeekday: 3, nights: 4 })
    const june16 = (await getDatePoll(trip.id, chris.id)).options.find((o) => o.startDate === '2027-06-16')!

    // Before any dates are announced, the email says nothing about dates.
    await sendSitesKickoff()
    expect(sent[0].text).toContain('Site selection for Chuckfest 2027 is open.\n\n')

    sent.length = 0
    await sendTentativeDates(chris.id, june16.id)
    sent.length = 0
    await updateTripSettings(chris.id, trip.id, { sitePollDeadline: '2027-01-14' })
    const summary = await sendSitesKickoff(new Date('2026-12-26T20:00:00Z'))
    expect(summary).toMatchObject({ people: 2, reached: 2, copies: 0 })
    expect(sent.map((s) => [s.to, s.kind])).toEqual([
      ['chris@x.com', 'kickoff_sites'],
      ['dee@x.com', 'kickoff_sites'],
    ])
    const mail = sent[1]
    expect(mail.subject).toBe('Chuckfest 2027: Time to pick where we go')
    expect(mail.text).toContain('Site selection for Chuckfest 2027 is open. The tentative dates are June 16–20.')
    expect(mail.text).toContain('There are 2 sites on the list')
    expect(mail.text).toContain('You get up to 5 votes and can change them until voting closes on Thu Jan 14.')
    const link = new URL(mail.text!.split('Vote on sites: ')[1])
    expect(link.searchParams.get('next')).toBe('/sites')
    expect(link.searchParams.get('m')).toBe(dee.id)

    // Locked dates replace the tentative ones.
    sent.length = 0
    await lockDates(chris.id, trip.id, june16.id)
    await sendSitesKickoff()
    expect(sent[0].text).toContain('Site selection for Chuckfest 2027 is open. The dates are June 16–20.')

    sent.length = 0
    await chooseSite(chris.id, trip.id, site.id)
    await expect(sendSitesKickoff()).rejects.toThrow(/already been chosen/)
    expect(sent).toEqual([])
  })

  it('reads as written', () => {
    const mail = sitesKickoff({ year: 2027, siteCount: 38, maxVotes: 5, deadline: null, dates: { startDate: '2027-06-16', endDate: '2027-06-20', tentative: true }, url: 'https://x/y?next=/sites' })
    expect(mail.text).toBe(
      [
        'Site selection for Chuckfest 2027 is open. The tentative dates are June 16–20.',
        "There are 38 sites on the list, each scored on the group's 100-point system: scenery, experience, access and permit odds. Vote for the ones you'd most like to go to. You get up to 5 votes and can change them until voting closes.",
        'The votes rank the sites. We go for the one at the top, and the next ones down are the backups.',
        'Don\'t want a site? Vote against it, with a note saying why. Know a great spot that\'s missing? Use "Suggest a hike" at the top of the Sites page.',
        'Vote on sites: https://x/y?next=/sites',
      ].join('\n\n'),
    )
    expect(mail.push).toEqual({ title: 'Chuckfest 2027: Time to pick where we go', body: 'Site selection is open. Vote for up to 5 of the 38 sites.', path: '/sites' })
  })
})

describe('the "is that No final?" email', () => {
  async function poll() {
    const chris = await seedMember(db, { name: 'Chris Admin', role: 'admin', email: 'chris@x.com' })
    const bo = await seedMember(db, { name: 'Bo Early', email: 'bo@x.com' })
    const di = await seedMember(db, { name: 'Di Late', email: 'di@x.com' })
    await seedMember(db, { name: 'Quiet One', email: 'quiet@x.com' })
    const trip = await createTrip(chris.id, 2027)
    await setStage(chris.id, trip.id, 'dates')
    await generateDateOptions(chris.id, trip.id, { from: '2027-06-01', to: '2027-07-31', startWeekday: 3, nights: 4 })
    const options = (await getDatePoll(trip.id, chris.id)).options
    const june = options.find((o) => o.startDate === '2027-06-16')!
    const july = options.find((o) => o.startDate === '2027-07-21')!
    await setDateResponse(chris.id, june.id, 'yes')
    await setDateResponse(chris.id, july.id, 'yes')
    await setDateResponse(bo.id, june.id, 'no')
    await setDateResponse(bo.id, july.id, 'yes')
    await setDateResponse(di.id, june.id, 'yes')
    await setDateResponse(di.id, july.id, 'no')
    return { chris, bo, di, trip, june, july }
  }

  it('goes to that one person, about their week, and says who else is being asked', async () => {
    const { chris, bo, di, trip, june, july } = await poll()
    // The poll lists each No with the member's id, which is what the Admin page offers to choose from.
    const listed = (await getDatePoll(trip.id, chris.id)).options.find((o) => o.id === june.id)!
    expect(listed.nos.map((m) => m.id)).toEqual([bo.id])

    const summary = await sendFirmNoAsk({ memberId: bo.id, dateOptionId: june.id }, { memberId: di.id, dateOptionId: july.id })
    expect(summary).toMatchObject({ people: 1, reached: 1, copies: 0 })
    expect(sent.map((s) => [s.to, s.kind])).toEqual([['bo@x.com', 'ask_firm_no']])
    const mail = sent[0]
    expect(mail.subject).toBe('Chuckfest 2027: Is the week of June 16 absolutely a no for you?')
    expect(mail.text).toContain('You said No to Wednesday, June 16 to Sunday, June 20.')
    // Three people have answered the poll, so that is the "core" group; the fourth has not.
    expect(mail.text).toContain("We ask because it's the week that works best for the rest of the core 3. We're also asking Di whether the week of July 21 could work.")
    const link = new URL(mail.text!.split('Open my dates: ')[1])
    expect(link.searchParams.get('next')).toBe('/dates')
    expect(link.searchParams.get('m')).toBe(bo.id)

    // The mirror image, to the other person.
    sent.length = 0
    await sendFirmNoAsk({ memberId: di.id, dateOptionId: july.id }, { memberId: bo.id, dateOptionId: june.id })
    expect(sent.map((s) => s.to)).toEqual(['di@x.com'])
    expect(sent[0].subject).toBe('Chuckfest 2027: Is the week of July 21 absolutely a no for you?')
    expect(sent[0].text).toContain("We're also asking Bo whether the week of June 16 could work.")
  })

  it('sends nothing when the answer is no longer a No, the pairing makes no sense, or the dates are locked', async () => {
    const { chris, bo, di, trip, june, july } = await poll()
    await expect(sendFirmNoAsk({ memberId: di.id, dateOptionId: june.id })).rejects.toThrow(/no longer has a No/)
    await expect(sendFirmNoAsk({ memberId: bo.id, dateOptionId: june.id }, { memberId: bo.id, dateOptionId: june.id })).rejects.toThrow(/different person/)
    await expect(sendFirmNoAsk({ memberId: bo.id, dateOptionId: june.id }, { memberId: di.id, dateOptionId: june.id })).rejects.toThrow(/no longer has a No/)
    await setDateResponse(bo.id, june.id, 'maybe')
    await expect(sendFirmNoAsk({ memberId: bo.id, dateOptionId: june.id })).rejects.toThrow(/no longer has a No/)
    await lockDates(chris.id, trip.id, july.id)
    await expect(sendFirmNoAsk({ memberId: di.id, dateOptionId: july.id })).rejects.toThrow(/already locked/)
    expect(sent).toEqual([])
  })

  it('reads as written', () => {
    const mail = firmNoAsk({
      year: 2027,
      dates: { startDate: '2027-06-16', endDate: '2027-06-20' },
      core: 7,
      alsoAsking: { name: 'Di', dates: { startDate: '2027-07-21', endDate: '2027-07-25' } },
      url: 'https://x/y?next=/dates',
    })
    expect(mail.text).toBe(
      [
        'Thank you for answering the date poll and putting in your times. We mean it: that is what lets us pick a week at all.',
        'One question. You said No to Wednesday, June 16 to Sunday, June 20. Is that week absolutely a no, or is there any way you could make it work?',
        "We ask because it's the week that works best for the rest of the core 7. We're also asking Di whether the week of July 21 could work.",
        "If it could work, change your answer to Yes or Maybe. If it's a firm no, leave it as No and add a note saying so, so we know you've seen this.",
        'Open my dates: https://x/y?next=/dates',
      ].join('\n\n'),
    )
    expect(mail.push).toEqual({ title: 'Is the week of June 16 absolutely a no?', body: "It's the week that works best for the rest of the core 7. Any way you could make it work?", path: '/dates' })
    const alone = firmNoAsk({ year: 2027, dates: { startDate: '2027-06-16', endDate: '2027-06-20' }, core: 7, alsoAsking: null, url: 'https://x/y' })
    expect(alone.text).toContain("We ask because it's the week that works best for the rest of the core 7.\n\n")
  })
})
