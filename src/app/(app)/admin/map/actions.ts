'use server'

import { revalidatePath } from 'next/cache'
import { adminOrThrow } from '@/server/session'
import { attempt } from '@/server/result'
import { getActiveTrip } from '@/server/trips'
import { addTripTrack, labelTrack, removeTripTrack } from '@/server/tracks'
import type { TrackLabel } from '@/lib/track-labels'
import { clearTripMap, setTripMap, setTripMapAudience } from '@/server/trip-map'
import type { TripMapAudience } from '@/lib/trip-map'

async function ctx() {
  const admin = await adminOrThrow()
  const trip = await getActiveTrip()
  if (!trip) throw new Error('No trip is being planned')
  return { admin, trip }
}

/**
 * Share a track file's tracks with everyone, labelled with the Chuckfest they are from.
 * The file is read in the browser, whatever its format; only the tracks are sent.
 */
export async function shareTracks(name: string, data: unknown, label: Partial<TrackLabel>) {
  return attempt(async () => {
    const { admin, trip } = await ctx()
    await addTripTrack(admin.id, trip.id, String(name ?? ''), data, label)
    revalidatePath('/admin/map')
    revalidatePath('/map')
  })
}

export async function unshareTracks(id: string) {
  return attempt(async () => {
    const { admin } = await ctx()
    await removeTripTrack(admin.id, String(id))
    revalidatePath('/admin/map')
    revalidatePath('/map')
  })
}

/** Change the year and place a shared track file is labelled with. */
export async function relabelTracks(id: string, label: Partial<TrackLabel>) {
  return attempt(async () => {
    const { admin } = await ctx()
    await labelTrack(admin.id, String(id), label)
    revalidatePath('/admin/map')
    revalidatePath('/map')
  })
}

/** Set the area every member saves to their phone from the Map tab. */
export async function setTripArea(bbox: unknown, name: string) {
  return attempt(async () => {
    const { admin, trip } = await ctx()
    const saved = await setTripMap(admin.id, trip.id, bbox, String(name ?? ''))
    revalidatePath('/admin/map')
    revalidatePath('/map')
    return `Set. Version ${saved.version} of the trip map is what phones will save now.`
  })
}

export async function clearTripArea() {
  return attempt(async () => {
    const { admin, trip } = await ctx()
    await clearTripMap(admin.id, trip.id)
    revalidatePath('/admin/map')
    revalidatePath('/map')
  })
}

/** Who sees the download button on the Map tab: admins only while it is tried out, or everyone. */
export async function setTripAudience(audience: TripMapAudience) {
  return attempt(async () => {
    const { admin } = await ctx()
    await setTripMapAudience(admin.id, audience)
    revalidatePath('/admin/map')
    revalidatePath('/map')
  })
}
