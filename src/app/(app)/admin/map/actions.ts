'use server'

import { revalidatePath } from 'next/cache'
import { adminOrThrow } from '@/server/session'
import { attempt } from '@/server/result'
import { getActiveTrip } from '@/server/trips'
import { addTripTrack, removeTripTrack } from '@/server/tracks'

async function ctx() {
  const admin = await adminOrThrow()
  const trip = await getActiveTrip()
  if (!trip) throw new Error('No trip is being planned')
  return { admin, trip }
}

/** Share a GPX file's tracks with everyone. The file is read in the browser; only the tracks are sent. */
export async function shareTracks(name: string, data: unknown) {
  return attempt(async () => {
    const { admin, trip } = await ctx()
    await addTripTrack(admin.id, trip.id, String(name ?? ''), data)
    revalidatePath('/admin/map')
  })
}

export async function unshareTracks(id: string) {
  return attempt(async () => {
    const { admin, trip } = await ctx()
    await removeTripTrack(admin.id, trip.id, String(id))
    revalidatePath('/admin/map')
  })
}
