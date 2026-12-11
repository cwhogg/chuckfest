import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Regression tests for the fixes made after the December 2026 review.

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

// A stand-in for the email provider: fails for any address containing "fail" until told otherwise.
const outbox: { to: string; subject: string }[] = []
let providerDown = false
vi.mock('resend', () => ({
  Resend: class {
    emails = {
      send: async (m: { to: string; subject: string }) => {
        if (providerDown || m.to.includes('fail')) return { error: { message: 'provider unavailable' } }
        outbox.push({ to: m.to, subject: m.subject })
        return { error: null }
      },
    }
  },
}))

import { eq } from 'drizzle-orm'
import { freshDb, seedMember, seedSite } from './db'
import type { Db } from '@/db'
import { dateOptions, members, notifications, permitAttempts, sessions, tripYears } from '@/db/schema'
import { emailLanding, safeNextPath, siteOrigin, trustedOrigins } from '@/lib/site-url'
import { sameBuild } from '@/lib/freshness'
import { requestSignInLink } from '@/lib/sign-in-request'
import { addMonths, isClockTime, permitOpensAt } from '@/lib/permits'
import { emailLinkPath, verifyEmailLink } from '@/server/links'
import { friendlyError } from '@/server/result'
import { MAX_ATTEMPTS, sendEmail } from '@/server/notify'
import { describeDelivery, runScheduledJobs, sendPollInvites, summarize } from '@/server/jobs'
import { confirmEmailChange, reissuePersonalLink, requestEmailChange } from '@/server/members'
import { addAttempt, getPermitPlan, refreshPermitWindows, syncPermitWindows } from '@/server/permits'
import { archiveTrip, chooseSite, createTrip, getActiveTrip, lockDates, reopenTrip, setStage, unlockDates } from '@/server/trips'
import { importRoster } from '@/app/(app)/admin/members/actions'

let db: Db
beforeEach(async () => {
  db = await freshDb()
  outbox.length = 0
  providerDown = false
  process.env.RESEND_API_KEY = 'test'
  delete process.env.EMAIL_TEST_MODE
  delete process.env.EMAILS_DISABLED
  current = null
})

const who = async (name: string, role: 'admin' | 'member', email?: string): Promise<Who> => {
  const m = await seedMember(db, { name, role, ...(email ? { email } : {}) })
  return { id: m.id, name: m.name, email: m.email, role }
}

describe('admin pages', () => {
  it('every admin page checks for an admin itself', () => {
    const root = path.resolve('src/app/(app)/admin')
    const pages = fs.readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('page.tsx'))
    expect(pages.length).toBeGreaterThanOrEqual(9)
    for (const page of pages) {
      const source = fs.readFileSync(path.join(root, page), 'utf8')
      expect(source, `${page} must call requireAdmin()`).toMatch(/await requireAdmin\(\)/)
    }
  })
})

describe('sending', () => {
  const message = { kind: 'test', subject: 'Hello', html: '<p>Hello</p>' }

  it('retries a failed send on later runs, up to the limit, and never sends twice', async () => {
    providerDown = true
    expect(await sendEmail({ ...message, dedupeKey: 'k1', to: 'ann@x.com' })).toMatchObject({ status: 'failed' })
    expect(await sendEmail({ ...message, dedupeKey: 'k1', to: 'ann@x.com' })).toMatchObject({ status: 'failed' })
    providerDown = false
    expect(await sendEmail({ ...message, dedupeKey: 'k1', to: 'ann@x.com' })).toEqual({ status: 'sent' })
    expect(await sendEmail({ ...message, dedupeKey: 'k1', to: 'ann@x.com' })).toEqual({ status: 'duplicate' })
    expect(outbox).toHaveLength(1)
    const [row] = await db.select().from(notifications).where(eq(notifications.dedupeKey, 'k1'))
    expect(row).toMatchObject({ status: 'sent', attempts: 3, error: null })
  })

  it('gives up after the last attempt', async () => {
    providerDown = true
    for (let i = 0; i < MAX_ATTEMPTS; i++) expect(await sendEmail({ ...message, dedupeKey: 'k2', to: 'ann@x.com' })).toMatchObject({ status: 'failed' })
    providerDown = false
    expect(await sendEmail({ ...message, dedupeKey: 'k2', to: 'ann@x.com' })).toEqual({ status: 'duplicate' })
    expect(outbox).toHaveLength(0)
  })

  it('reports how many invites actually went out', async () => {
    const admin = await who('Admin', 'admin', 'admin@x.com')
    await who('Ann', 'member', 'ann@x.com')
    await who('Bob', 'member', 'bob-fail@x.com')
    await db.insert(members).values({ name: 'Quiet', email: 'quiet@x.com', notifyEmail: false })
    await createTrip(admin.id, 2027)
    const summary = await sendPollInvites('dates')
    expect(summary).toEqual({ people: 4, reached: 2, failed: 1, notSent: 1, copies: 0 })
    expect(describeDelivery(summary)).toBe(
      'Sent to 2 of 4 members. 1 failed: see Admin → Messages for the reason. 1 not sent (notifications off, sending switched off, or already sent this minute).',
    )
    expect(summarize([])).toEqual({ people: 0, reached: 0, failed: 0, notSent: 0 })
  })
})

describe('sign-in links', () => {
  it('email links verify until they expire and cannot be altered', () => {
    const now = new Date('2027-01-01T00:00:00Z')
    const link = new URL(emailLinkPath('member-1', '/dates', now), 'https://x.test')
    const [m, e, s] = ['m', 'e', 's'].map((k) => link.searchParams.get(k)!)
    expect(link.pathname).toBe('/api/auth/email-link')
    expect(link.searchParams.get('next')).toBe('/dates')
    expect(verifyEmailLink(m, Number(e), s, now)).toBe(true)
    expect(verifyEmailLink(m, Number(e), s, new Date('2027-01-07T23:00:00Z'))).toBe(true)
    expect(verifyEmailLink(m, Number(e), s, new Date('2027-01-08T00:00:01Z'))).toBe(false) // a week later
    expect(verifyEmailLink('member-2', Number(e), s, now)).toBe(false) // someone else's id
    expect(verifyEmailLink(m, Number(e) + 86_400, s, now)).toBe(false) // extended expiry
  })

  it('only allows redirects that stay on the site', () => {
    expect(safeNextPath('/dates')).toBe('/dates')
    expect(safeNextPath('/sites/abc?x=1')).toBe('/sites/abc?x=1')
    for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', 'dates', '', null, undefined]) expect(safeNextPath(bad)).toBe('/')
  })

  it('accepts sign-in on the custom domain and on the extra addresses listed', () => {
    vi.stubEnv('APP_URL', 'https://www.trip.example')
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'trip.example')
    vi.stubEnv('EXTRA_TRUSTED_ORIGINS', 'https://old.example/, not-a-url, http://plain.example')
    try {
      expect(siteOrigin()).toBe('https://www.trip.example')
      const origins = trustedOrigins()
      expect(origins).toEqual(expect.arrayContaining(['https://www.trip.example', 'https://trip.example', 'https://old.example']))
      expect(origins).not.toContain('not-a-url')
      expect(origins).not.toContain('http://plain.example')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('the sign-in form always gets an answer, even when the request fails or hangs', async () => {
    expect(await requestSignInLink(async () => ({ error: null }))).toBe('sent')
    // Unknown address or bad input: do not reveal who is on the roster.
    expect(await requestSignInLink(async () => ({ error: { status: 400 } }))).toBe('sent')
    expect(await requestSignInLink(async () => ({ error: { status: 404 } }))).toBe('sent')
    expect(await requestSignInLink(async () => ({ error: { status: 500 } }))).toBe('error')
    expect(await requestSignInLink(async () => ({ error: {} }))).toBe('error')
    // The browser could not reach the site at all (for example, the address has moved).
    expect(await requestSignInLink(() => Promise.reject(new TypeError('Failed to fetch')))).toBe('error')
    // The request never comes back.
    expect(await requestSignInLink(() => new Promise(() => {}), 20)).toBe('error')
  })

  it('replacing a personal link signs the member out everywhere', async () => {
    const admin = await who('Admin', 'admin')
    const ann = await who('Ann', 'member')
    await db.insert(sessions).values({ id: 's1', userId: ann.id, token: 't1', expiresAt: new Date(Date.now() + 86_400_000) })
    await reissuePersonalLink(admin.id, ann.id)
    expect(await db.select().from(sessions).where(eq(sessions.userId, ann.id))).toHaveLength(0)
  })
})

describe('changing your own email', () => {
  it('takes effect only when the emailed link is opened', async () => {
    const ann = await who('Ann', 'member', 'ann@old.example')
    const { token, email } = await requestEmailChange(ann.id, '  Ann@New.com ')
    expect(email).toBe('ann@new.com')
    expect((await db.select().from(members).where(eq(members.id, ann.id)))[0].email).toBe('ann@old.example')
    expect(await confirmEmailChange('wrong-token-wrong-token')).toBeNull()
    expect(await confirmEmailChange(token)).toBe('ann@new.com')
    expect((await db.select().from(members).where(eq(members.id, ann.id)))[0].email).toBe('ann@new.com')
    expect(await confirmEmailChange(token)).toBeNull() // single use
  })

  it('refuses a bad address, the same address and one another member uses', async () => {
    const ann = await who('Ann', 'member', 'ann@x.com')
    await who('Bob', 'member', 'bob@x.com')
    await expect(requestEmailChange(ann.id, 'not-an-email')).rejects.toThrow(/looks wrong/)
    await expect(requestEmailChange(ann.id, 'ann@x.com')).rejects.toThrow(/already your email/)
    await expect(requestEmailChange(ann.id, 'BOB@x.com')).rejects.toThrow(/Another member/)
  })

  it('a newer request replaces an older one', async () => {
    const ann = await who('Ann', 'member', 'ann@x.com')
    const first = await requestEmailChange(ann.id, 'one@x.com')
    const second = await requestEmailChange(ann.id, 'two@x.com')
    expect(await confirmEmailChange(first.token)).toBeNull()
    expect(await confirmEmailChange(second.token)).toBe('two@x.com')
  })
})

describe('roster import', () => {
  const run = (roster: string, mode: 'preview' | 'apply') => {
    const f = new FormData()
    f.set('roster', roster)
    f.set('mode', mode)
    return importRoster(f)
  }

  it('previews without changing anything, then applies', async () => {
    current = await who('Admin', 'admin', 'admin@x.com')
    const brian = await who('Brian H', 'member', 'brianh@chuckfest.example')
    const roster = 'Brian H, brian.h@real.com\nNew Person, new@real.com'
    const preview = await run(roster, 'preview')
    expect(preview).toMatchObject({ ok: true })
    expect((preview as { data: string }).data).toContain('Preview only, nothing changed yet. Press Apply to make 2 changes.')
    expect((preview as { data: string }).data).toContain('New Person: will be added as a NEW member')
    expect((await db.select().from(members).where(eq(members.id, brian.id)))[0].email).toBe('brianh@chuckfest.example')

    const applied = await run(roster, 'apply')
    expect((applied as { data: string }).data).toContain('Done: 2 changes.')
    expect((await db.select().from(members).where(eq(members.id, brian.id)))[0].email).toBe('brian.h@real.com')
    expect(await db.select().from(members)).toHaveLength(3)
  })

  it('never matches on first name alone', async () => {
    current = await who('Admin', 'admin', 'admin@x.com')
    const brianH = await who('Brian H', 'member', 'bh@chuckfest.example')
    const brianP = await who('Brian P', 'member', 'bp@chuckfest.example')
    const res = await run('Brian Haus, haus@real.com', 'apply')
    expect((res as { data: string }).data).toContain('Brian Haus: added as a new member')
    // Neither existing Brian was renamed or re-addressed.
    expect((await db.select().from(members).where(eq(members.id, brianH.id)))[0]).toMatchObject({ name: 'Brian H', email: 'bh@chuckfest.example' })
    expect((await db.select().from(members).where(eq(members.id, brianP.id)))[0]).toMatchObject({ name: 'Brian P', email: 'bp@chuckfest.example' })
  })

  it('skips repeated emails and lines without an email', async () => {
    current = await who('Admin', 'admin', 'admin@x.com')
    const res = await run('A One, same@x.com\nB Two, same@x.com\nC Three', 'apply')
    const text = (res as { data: string }).data
    expect(text).toContain('B Two: skipped, same@x.com appears twice in this list')
    expect(text).toContain('C Three: skipped, no valid email')
    expect(await db.select().from(members)).toHaveLength(2)
  })

  it('is admin-only', async () => {
    current = await who('Ann', 'member')
    expect(await run('X, x@x.com', 'apply')).toEqual({ ok: false, error: 'Admins only' })
  })
})

describe('permit timing', () => {
  const rules = { name: 'Lake', permitType: 'rolling' as const, permitAdvanceDays: null, permitOpenTime: '07:00', permitFixedOpenDate: null, permitLotteryOpen: null }

  it('"6 months ahead" opens on the same day of the month', () => {
    expect(addMonths('2027-07-04', -6)).toBe('2027-01-04')
    expect(addMonths('2027-09-15', -6)).toBe('2027-03-15')
    expect(addMonths('2027-08-31', -6)).toBe('2027-02-28') // no Feb 31: the month's last day
    expect(addMonths('2027-01-15', -6)).toBe('2026-07-15')
    // July 14 start: January 14 at 7:00 am Pacific (standard time, UTC-8).
    expect(permitOpensAt({ ...rules, permitAdvanceMonths: 6 }, '2027-07-14')?.toISOString()).toBe('2027-01-14T15:00:00.000Z')
    // Months win over days when both are set.
    expect(permitOpensAt({ ...rules, permitAdvanceMonths: 6, permitAdvanceDays: 180 }, '2027-07-14')?.toISOString()).toBe('2027-01-14T15:00:00.000Z')
  })

  it('a weekly lottery opens a set number of days before the Sunday of the trip\'s week', () => {
    const yosemite = { ...rules, permitType: 'lottery' as const, permitAdvanceDays: 175, permitOpenTime: '00:01' }
    // Park schedule: trips starting Jul 11–17, 2027 → lottery opens Sunday Jan 17, 2027 at 12:01 am Pacific.
    for (const start of ['2027-07-11', '2027-07-14', '2027-07-17']) expect(permitOpensAt(yosemite, start)?.toISOString()).toBe('2027-01-17T08:01:00.000Z')
    expect(permitOpensAt(yosemite, '2027-07-18')?.toISOString()).toBe('2027-01-24T08:01:00.000Z')
    // A yearly lottery date that is present but malformed is not replaced by the weekly rule.
    expect(permitOpensAt({ ...yosemite, permitLotteryOpen: 'March' }, '2027-07-14')).toBeNull()
  })

  it('recognises valid opening times', () => {
    for (const ok of ['07:00', '7:00', '00:01', '23:59']) expect(isClockTime(ok)).toBe(true)
    for (const bad of ['25:00', '7am', '07:60', '', null, undefined]) expect(isClockTime(bad)).toBe(false)
  })
})

describe('trip stage and permit windows follow decisions', () => {
  it('locking dates and choosing a site move the stage and create the permit window', async () => {
    const admin = await who('Admin', 'admin')
    const site = await seedSite(db, { name: 'Ediza Lake', permitAdvanceMonths: 6, permitAdvanceDays: null })
    const trip = await createTrip(admin.id, 2027)
    await setStage(admin.id, trip.id, 'dates')
    await lockDates(admin.id, trip.id, null, { startDate: '2027-07-14', endDate: '2027-07-18' })
    expect((await getActiveTrip())?.stage).toBe('site')
    expect(await refreshPermitWindows(admin.id, trip.id)).toBeNull() // no site yet: nothing to do, no error

    await chooseSite(admin.id, trip.id, site.id)
    expect((await getActiveTrip())?.stage).toBe('permits')
    await refreshPermitWindows(admin.id, trip.id)
    const plan = await getPermitPlan(trip.id)
    expect(plan.windows).toHaveLength(1)
    expect(plan.windows[0].window.opensAt.toISOString()).toBe('2027-01-14T15:00:00.000Z')
  })

  it('changing the dates moves the window and keeps the people assigned to it', async () => {
    const admin = await who('Admin', 'admin')
    const vol = await who('Vol', 'member')
    const site = await seedSite(db, { name: 'Ediza Lake', permitAdvanceMonths: 6, permitAdvanceDays: null })
    const trip = await createTrip(admin.id, 2027)
    await lockDates(admin.id, trip.id, null, { startDate: '2027-07-14', endDate: '2027-07-18' })
    await chooseSite(admin.id, trip.id, site.id)
    await syncPermitWindows(admin.id, trip.id)
    const before = (await getPermitPlan(trip.id)).windows[0].window
    await addAttempt(admin.id, before.id, vol.id)

    await unlockDates(admin.id, trip.id)
    expect((await getPermitPlan(trip.id)).windows).toHaveLength(0) // nothing to show while dates are open
    await lockDates(admin.id, trip.id, null, { startDate: '2027-07-21', endDate: '2027-07-25' })
    await refreshPermitWindows(admin.id, trip.id)

    const after = await getPermitPlan(trip.id)
    expect(after.windows).toHaveLength(1)
    expect(after.windows[0].window.id).toBe(before.id)
    expect(after.windows[0].window.opensAt.toISOString()).toBe('2027-01-21T15:00:00.000Z')
    expect(await db.select().from(permitAttempts).where(eq(permitAttempts.windowId, before.id))).toHaveLength(1)
  })

  it('an archived trip can be reopened, unless a later one exists', async () => {
    const admin = await who('Admin', 'admin')
    const t27 = await createTrip(admin.id, 2027)
    await expect(reopenTrip(admin.id, t27.id)).rejects.toThrow(/not archived/)
    await archiveTrip(admin.id, t27.id)
    await reopenTrip(admin.id, t27.id)
    expect((await getActiveTrip())?.stage).toBe('trip')
    await archiveTrip(admin.id, t27.id)
    await createTrip(admin.id, 2028)
    await expect(reopenTrip(admin.id, t27.id)).rejects.toThrow(/later trip/)
  })
})

describe('scheduled job', () => {
  it('sends a permit alarm late if runs were missed, and only the latest one', async () => {
    const admin = await who('Admin', 'admin', 'admin@x.com')
    const site = await seedSite(db, { name: 'Ediza Lake', permitAdvanceMonths: 6, permitAdvanceDays: null })
    const trip = await createTrip(admin.id, 2027)
    await lockDates(admin.id, trip.id, null, { startDate: '2027-07-14', endDate: '2027-07-18' })
    await chooseSite(admin.id, trip.id, site.id)
    await syncPermitWindows(admin.id, trip.id) // opens 2027-01-14 15:00Z

    // The job was down from before the 3-day alarm until 10 hours after the 1-day alarm.
    const log = await runScheduledJobs(new Date('2027-01-14T01:00:00Z'))
    expect(log).toEqual(['permit alarm Ediza Lake -1440m → 1'])
    expect(outbox).toHaveLength(1)
    expect(outbox[0].subject).toMatch(/1 day/)

    // The next run has nothing left to do for that alarm.
    expect(await runScheduledJobs(new Date('2027-01-14T01:05:00Z'))).toEqual([])
    expect(outbox).toHaveLength(1)
  })

  it('a healthy run reports no failed parts and sends each reminder once', async () => {
    const admin = await who('Admin', 'admin', 'admin@x.com')
    const trip = await createTrip(admin.id, 2027)
    await setStage(admin.id, trip.id, 'dates')
    await db.update(tripYears).set({ datePollDeadline: '2027-03-10' }).where(eq(tripYears.id, trip.id))
    await db.insert(dateOptions).values({ tripYearId: trip.id, startDate: '2027-07-14', endDate: '2027-07-18' })
    const first = await runScheduledJobs(new Date('2027-03-07T17:05:00Z')) // 9:05 am Pacific, three days before
    expect(first).toEqual(['nudge dates -3d → 1'])
    expect(await runScheduledJobs(new Date('2027-03-07T17:10:00Z'))).toEqual([])
    expect(outbox).toHaveLength(1)
  })
})

describe('error messages', () => {
  it('hides database text and explains a duplicate', () => {
    expect(friendlyError(new Error('Lock the dates first'))).toBe('Lock the dates first')
    expect(friendlyError(Object.assign(new Error('Failed query: insert into "members" ...'), { cause: { code: '23505' } }))).toMatch(/already exists/)
    expect(friendlyError(new Error('Failed query: select 1 params: '))).toMatch(/problem on our side/)
    expect(friendlyError('nope')).toBe('Something went wrong')
  })
})

describe('where a link in an email lands', () => {
  it('shows the landing page first to someone who has never signed in and is headed for the date poll', () => {
    expect(emailLanding('/dates', false)).toBe('/hello')
    expect(emailLanding('/hello', false)).toBe('/hello')
  })

  it('takes everyone else where the link says', () => {
    expect(emailLanding('/dates', true)).toBe('/dates')
    // A permit alarm is urgent: it never detours, even on a first visit.
    expect(emailLanding('/permits', false)).toBe('/permits')
    expect(emailLanding('/trip', false)).toBe('/trip')
    expect(emailLanding(undefined, false)).toBe('/')
    expect(emailLanding('//evil.example', false)).toBe('/')
  })
})

describe('telling a stale tab from a current one', () => {
  it('compares the build a page came from with the build that is live', () => {
    expect(sameBuild('a875800', 'a875800')).toBe(true)
    expect(sameBuild('212ade6', 'a875800')).toBe(false)
    // Local development has no build id; nothing is ever stale there.
    expect(sameBuild('dev', 'a875800')).toBe(true)
    expect(sameBuild('a875800', undefined)).toBe(true)
  })
})
