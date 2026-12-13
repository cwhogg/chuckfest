import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

import { freshDb, seedMember, seedSite } from './db'
import type { Db } from '@/db'
import { auditLog, events } from '@/db/schema'
import { describeEvent, describeVisit, groupVisits, pageName, type VisitEvent } from '@/lib/visits'
import { recordEvents } from '@/server/tracking'
import { getActivity } from '@/server/activity'
import { createTrip, generateDateOptions, setStage } from '@/server/trips'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 CriOS/158 Mobile Safari/604.1'
const at = (minute: number) => new Date(Date.UTC(2026, 11, 11, 2, minute))
const ev = (memberId: string, kind: VisitEvent['kind'], path: string, minute: number, label: string | null = null): VisitEvent => ({ memberId, kind, path, label, at: at(minute) })

describe('reading a visit', () => {
  it('names pages the way members know them', () => {
    expect(['/', '/hello', '/dates', '/trip/gear', '/me', '/admin/dates', '/admin/map'].map((p) => pageName(p))).toEqual(['Home', 'the landing page', 'Dates', 'Shared gear', 'their profile', 'Admin', 'the admin map'])
    expect(pageName('/sites/abc', (id) => (id === 'abc' ? 'Ediza Lake' : undefined))).toBe('Ediza Lake')
    expect(pageName('/sites/zzz', () => undefined)).toBe('a site page')
  })

  it('groups a run of activity into one visit and starts a new one after half an hour', () => {
    const visits = groupVisits([
      ev('m', 'view', '/hello', 40),
      ev('m', 'click', '/hello', 41, 'Update Status'),
      ev('m', 'view', '/', 41),
      ev('m', 'click', '/', 42, 'Yes'),
      ev('m', 'problem', '/', 42, 'Dates are already locked'),
      ev('m', 'view', '/dates', 43),
      ev('m', 'view', '/', 44),
      // Later the same evening.
      ev('m', 'view', '/sites', 44 + 45),
    ])
    expect(visits.map(describeVisit)).toEqual(['Visited Sites (no presses, under a minute)', 'Visited the landing page, Home and Dates (2 presses, 4 minutes)'])
    expect(visits[1].troubles.map((t) => describeEvent(t))).toEqual(['Was told "Dates are already locked" on Home'])
  })

  it('puts each event in words', () => {
    expect(describeEvent(ev('m', 'view', '/dates', 0))).toBe('Looked at Dates')
    expect(describeEvent(ev('m', 'click', '/hello', 0, 'Update Status'))).toBe('Pressed "Update Status" on the landing page')
    expect(describeEvent(ev('m', 'error', '/map', 0, 'WebGL not supported'))).toBe('Hit an error on Map: "WebGL not supported"')
  })
})

describe('recording and showing visits', () => {
  let db: Db
  beforeEach(async () => {
    db = await freshDb()
  })

  it('stores what a browser sends, checked, and never from a scripted browser', async () => {
    const ann = await seedMember(db, { name: 'Ann' })
    const stored = await recordEvents(ann.id, IPHONE, {
      events: [
        { kind: 'view', path: '/dates?x=1#top' },
        { kind: 'click', path: '/dates', label: '  Yes  \n' },
        { kind: 'click', path: '/dates', label: 'x'.repeat(500) },
        { kind: 'made-up', path: '/dates' },
        { kind: 'view', path: 'https://elsewhere.example/' },
        { kind: 'view', path: '//elsewhere.example' },
        'nonsense',
      ],
    })
    expect(stored).toBe(3)
    const rows = await db.select().from(events)
    expect(rows.map((r) => [r.kind, r.path, r.label?.length ?? null, r.device])).toEqual([
      ['view', '/dates', null, 'iPhone'],
      ['click', '/dates', 3, 'iPhone'],
      ['click', '/dates', 140, 'iPhone'],
    ])
    // Events in one batch keep their order: each says how long ago it happened.
    const bob = await seedMember(db, { name: 'Bob' })
    await recordEvents(bob.id, IPHONE, { events: [{ kind: 'click', path: '/', label: 'Sites', ago: 900 }, { kind: 'view', path: '/sites', ago: 100 }, { kind: 'view', path: '/', ago: 5000 }] })
    const his = (await db.select().from(events)).filter((r) => r.memberId === bob.id).sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime())
    expect(his.map((r) => `${r.kind} ${r.path}`)).toEqual(['view /', 'click /', 'view /sites'])
    expect(await recordEvents(ann.id, 'Mozilla/5.0 HeadlessChrome/131', { events: [{ kind: 'view', path: '/' }] })).toBe(0)
    expect(await recordEvents(ann.id, IPHONE, null)).toBe(0)
  })

  it('shows a visit as one line in Activity, every step for one person, and flags trouble and stalled sign-ins', async () => {
    const admin = await seedMember(db, { name: 'Admin', role: 'admin' })
    const ann = await seedMember(db, { name: 'Ann' })
    const site = await seedSite(db, { name: 'Ediza Lake' })
    const trip = await createTrip(admin.id, 2027)
    await generateDateOptions(admin.id, trip.id, { from: '2027-06-01', to: '2027-06-30', startWeekday: 3, nights: 4 })
    const active = await setStage(admin.id, trip.id, 'dates').then(async () => (await import('@/server/trips')).getActiveTrip())
    // Ann signed in and looked around a minute ago, hit a problem, and answered nothing.
    const now = Date.now()
    await db.insert(auditLog).values({ memberId: ann.id, action: 'auth.sign_in', details: { method: 'a link in an email', device: 'iPhone' }, createdAt: new Date(now - 5 * 60_000) })
    await db.insert(events).values([
      { memberId: ann.id, kind: 'view', path: '/hello', device: 'iPhone', createdAt: new Date(now - 4 * 60_000) },
      { memberId: ann.id, kind: 'click', path: '/hello', label: 'Update Status', device: 'iPhone', createdAt: new Date(now - 3.5 * 60_000) },
      { memberId: ann.id, kind: 'view', path: '/', device: 'iPhone', createdAt: new Date(now - 3 * 60_000) },
      { memberId: ann.id, kind: 'problem', path: '/', label: 'Not saved. Reload the page and try again.', device: 'iPhone', createdAt: new Date(now - 2.5 * 60_000) },
      { memberId: ann.id, kind: 'view', path: `/sites/${site.id}`, device: 'iPhone', createdAt: new Date(now - 2 * 60_000) },
    ])

    const feed = await getActivity(active)
    const lines = feed.entries.map((e) => `${e.who}: ${e.what}`)
    expect(lines).toContain('Ann: Visited the landing page, Home and Ediza Lake (1 press, 2 minutes)')
    expect(lines).toContain('Ann: Was told "Not saved. Reload the page and try again." on Home')
    expect(feed.troubles.map((t) => t.what)).toEqual(['Was told "Not saved. Reload the page and try again." on Home'])
    expect(feed.stalled).toMatchObject([{ name: 'Ann', lastPage: { page: 'Ediza Lake' }, lastDevice: 'iPhone' }])
    expect(feed.people.find((p) => p.id === ann.id)?.lastActive?.what).toBe('Visited the landing page, Home and Ediza Lake (1 press, 2 minutes)')

    const hers = await getActivity(active, { memberId: ann.id, limit: 500 })
    expect(hers.entries.map((e) => e.what)).toEqual([
      'Looked at Ediza Lake',
      'Was told "Not saved. Reload the page and try again." on Home',
      'Looked at Home',
      'Pressed "Update Status" on the landing page',
      'Looked at the landing page',
      'Signed in with a link in an email on an iPhone',
    ])
  })
})
