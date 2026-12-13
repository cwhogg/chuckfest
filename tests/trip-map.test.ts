import { beforeEach, describe, expect, it } from 'vitest'
import { freshDb, seedMember } from './db'
import type { Db } from '@/db'
import { describeAction } from '@/lib/activity-text'
import { appleBrowser, isAppleMobile, savedState } from '@/lib/trip-map'
import { launchKey, launchKeyMember, verifyLaunchKey } from '@/server/links'
import { clearTripMap, getTripMap, launchKeyFor, recordTripMapStatus, setTripMap, setTripMapAudience, tripMapAudience, tripMapReadiness } from '@/server/trip-map'
import { createTrip } from '@/server/trips'

let db: Db
beforeEach(async () => {
  db = await freshDb()
})

// About 10 miles across, around the Minarets.
const AREA = [-119.26, 37.65, -119.08, 37.79]
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'

describe('the trip map area', () => {
  it('is set by an admin, replaced with a new version each time, and can be removed', async () => {
    const admin = await seedMember(db, { role: 'admin' })
    const trip = await createTrip(admin.id, 2027)
    expect(await getTripMap(trip.id)).toBeNull()

    const first = await setTripMap(admin.id, trip.id, AREA, '  Ediza   Lake area ')
    expect(first).toMatchObject({ tripId: trip.id, name: 'Ediza Lake area', version: 1, bbox: AREA })
    expect(await getTripMap(trip.id)).toEqual(first)

    const second = await setTripMap(admin.id, trip.id, [-119.3, 37.6, -119.05, 37.8], '')
    expect(second).toMatchObject({ name: 'Trip map', version: 2 })

    await clearTripMap(admin.id, trip.id)
    expect(await getTripMap(trip.id)).toBeNull()
  })

  it('refuses anything that is not a sensible area, or is too large for one download', async () => {
    const admin = await seedMember(db, { role: 'admin' })
    const trip = await createTrip(admin.id, 2027)
    for (const bad of [null, 'here', [1, 2, 3], [-119, 37.8, -119.2, 37.6], [NaN, 0, 1, 1]]) {
      await expect(setTripMap(admin.id, trip.id, bad, 'x')).rejects.toThrow(/not a map area/)
    }
    // Roughly 55 miles across.
    await expect(setTripMap(admin.id, trip.id, [-119.6, 37.3, -118.6, 38.1], 'Half the Sierra')).rejects.toThrow(/too large/)
    expect(await getTripMap(trip.id)).toBeNull()
  })

  it('is for admins only until it is switched on for everyone', async () => {
    const admin = await seedMember(db, { role: 'admin' })
    expect(await tripMapAudience()).toBe('admins')
    await setTripMapAudience(admin.id, 'everyone')
    expect(await tripMapAudience()).toBe('everyone')
    await setTripMapAudience(admin.id, 'admins')
    expect(await tripMapAudience()).toBe('admins')
  })
})

describe('which phones have the trip map', () => {
  it('shows where each phone stands now: saved, proven with no signal, cleared by the phone, or removed', async () => {
    const admin = await seedMember(db, { name: 'Chris', role: 'admin' })
    const ann = await seedMember(db, { name: 'Ann' })
    const bo = await seedMember(db, { name: 'Bo' })
    await seedMember(db, { name: 'Nobody yet' })
    const trip = await createTrip(admin.id, 2027)
    const other = await createTrip(admin.id, 2028)
    const report = (status: 'saved' | 'removed' | 'missing' | 'offline_ok', installed = true, tripId = trip.id) => ({ status, tripId, version: 1, bytes: 25_000_000, installed })

    // Chris saved it in the Home Screen app, then opened it with no signal.
    await recordTripMapStatus(admin.id, report('saved'), IPHONE)
    await recordTripMapStatus(admin.id, report('offline_ok'), IPHONE)
    // Ann saved it in the browser and proved it, and later the phone cleared it: the proof no longer counts.
    await recordTripMapStatus(ann.id, report('saved', false), IPHONE)
    await recordTripMapStatus(ann.id, report('offline_ok', false), IPHONE)
    await recordTripMapStatus(ann.id, report('missing', false), IPHONE)
    // Bo saved another year's map only.
    await recordTripMapStatus(bo.id, report('saved', true, other.id), IPHONE)

    const phones = await tripMapReadiness(trip.id)
    expect(phones.map((p) => [p.name, p.status, p.provenOffline, p.installed, p.device])).toEqual([
      ['Ann', 'missing', false, false, 'iPhone'],
      ['Chris', 'saved', true, true, 'iPhone'],
    ])
    await expect(recordTripMapStatus(bo.id, { ...report('saved'), status: 'hacked' as never }, IPHONE)).rejects.toThrow(/Unknown status/)
  })

  it('reads plainly in Activity', () => {
    expect(describeAction('map.saved', { device: 'iPhone', installed: true })).toBe('Saved the trip map on an iPhone, in the Home Screen app')
    expect(describeAction('map.saved', { device: 'Android phone', installed: false })).toBe('Saved the trip map on an Android phone, in the browser')
    expect(describeAction('map.offline_ok', { device: 'iPhone' })).toBe('Opened the saved trip map with no signal on an iPhone: it works')
    expect(describeAction('map.missing', {})).toBe('The saved trip map was gone from their phone (the phone cleared it)')
    expect(describeAction('map.trip_area', { name: 'Ediza Lake area', version: 2 })).toBe('Set the trip map area "Ediza Lake area" (version 2)')
    expect(describeAction('map.audience', { audience: 'everyone' })).toBe('Switched the trip map download on for every member')
    expect(describeAction('auth.sign_in', { method: 'the Home Screen app', device: 'iPhone' })).toBe('Signed in with the Home Screen app on an iPhone')
  })
})

describe('the Home Screen icon', () => {
  it('carries a key for one member that stops working when their personal link is reissued', async () => {
    const key = launchKey('member-1', 'token-aaaaaaaaaaaaaaaaaaaaaaaa')
    expect(launchKeyMember(key)).toBe('member-1')
    expect(verifyLaunchKey(key, 'member-1', 'token-aaaaaaaaaaaaaaaaaaaaaaaa')).toBe(true)
    // Another member, a reissued link, or a tampered key: all refused.
    expect(verifyLaunchKey(key, 'member-2', 'token-aaaaaaaaaaaaaaaaaaaaaaaa')).toBe(false)
    expect(verifyLaunchKey(key, 'member-1', 'token-bbbbbbbbbbbbbbbbbbbbbbbb')).toBe(false)
    expect(verifyLaunchKey(`${key}x`, 'member-1', 'token-aaaaaaaaaaaaaaaaaaaaaaaa')).toBe(false)
    expect(launchKeyMember('no-dot-here')).toBeNull()
    // The key never contains the personal link itself.
    expect(key).not.toContain('token-aaaa')
  })

  it('gives a member with no personal link one, and the same key every time after', async () => {
    const m = await seedMember(db, { name: 'Ann', personalLinkToken: null })
    const key = await launchKeyFor(m.id)
    expect(launchKeyMember(key)).toBe(m.id)
    expect(await launchKeyFor(m.id)).toBe(key)
  })
})

describe('what kind of phone this is', () => {
  it('knows iPhones and iPads, including an iPad that calls itself a Mac', () => {
    expect(isAppleMobile(IPHONE)).toBe(true)
    expect(isAppleMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15', 5)).toBe(true)
    expect(isAppleMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15', 0)).toBe(false)
    expect(isAppleMobile('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36', 5)).toBe(false)
  })

  it('tells Safari from Chrome from a page opened inside another app', () => {
    expect(appleBrowser(IPHONE)).toBe('safari')
    expect(appleBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1')).toBe('chrome')
    expect(appleBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148')).toBe('other')
    expect(appleBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/345.0 Mobile/15E148 Safari/604.1')).toBe('other')
  })

  it('compares a saved copy with what the admins have set now', () => {
    const current = { tripId: 't1', version: 3, name: 'x', bbox: AREA as [number, number, number, number] }
    expect(savedState(null, current)).toBe('none')
    expect(savedState({ tripId: 't1', version: 3 }, current)).toBe('current')
    expect(savedState({ tripId: 't1', version: 2 }, current)).toBe('outdated')
    expect(savedState({ tripId: 'last-year', version: 3 }, current)).toBe('none')
    expect(savedState({ tripId: 't1', version: 3 }, null)).toBe('none')
  })
})
