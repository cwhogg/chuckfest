import type { Bbox } from './geo'

/** The area the admins chose for a trip. `version` goes up each time they change it. */
export type TripMap = { tripId: string; bbox: Bbox; name: string; version: number }

export type TripMapAudience = 'admins' | 'everyone'

/**
 * What a phone tells the site about its saved map:
 * saved, removed by the member, found missing (the phone cleared it), or opened with no signal.
 */
export const TRIP_MAP_ACTIONS = ['saved', 'removed', 'missing', 'offline_ok'] as const
export type TripMapStatus = (typeof TRIP_MAP_ACTIONS)[number]
export type TripMapReport = { status: TripMapStatus; tripId: string; version: number; bytes: number; installed: boolean }

/**
 * Is this an iPhone or iPad? Their browsers may clear a site's saved data after a week unless
 * the site is on the Home Screen, so they are sent there before saving a map. An iPad can call
 * itself a Mac; a Mac with a touch screen does not exist, so touch points settle it.
 */
export function isAppleMobile(userAgent: string, maxTouchPoints = 0): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
}

/** Which app the page is open in, for the right "Add to Home Screen" instructions. */
export function appleBrowser(userAgent: string): 'safari' | 'chrome' | 'other' {
  if (/CriOS/.test(userAgent)) return 'chrome'
  // Apps that show pages inside themselves (mail, messaging, social) cannot add to the Home Screen.
  if (/FxiOS|EdgiOS|GSA|FBAN|FBAV|Instagram|Line\//.test(userAgent) || !/Safari\//.test(userAgent)) return 'other'
  return 'safari'
}

/** How a saved copy of the trip map compares with what the admins have set now. */
export function savedState(saved: { tripId: string; version: number } | null, current: TripMap | null): 'none' | 'current' | 'outdated' {
  if (!saved || !current || saved.tripId !== current.tripId) return 'none'
  return saved.version === current.version ? 'current' : 'outdated'
}
