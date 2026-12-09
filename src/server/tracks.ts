import 'server-only'
import { and, asc, eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { tripTracks } from '@/db/schema'
import { cleanGpxData } from '@/lib/gpx'
import { audit } from './trips'

const MAX_FILES_PER_TRIP = 20

export async function listTripTracks(tripId: string) {
  return db.select().from(tripTracks).where(eq(tripTracks.tripYearId, tripId)).orderBy(asc(tripTracks.createdAt))
}

/** Attach a GPX file's tracks to the trip. `data` comes from a browser, so it is checked again here. */
export async function addTripTrack(actorId: string, tripId: string, name: string, data: unknown) {
  const clean = cleanGpxData(data)
  const title = name.trim().replace(/\.gpx$/i, '').slice(0, 100) || 'Tracks'
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(tripTracks).where(eq(tripTracks.tripYearId, tripId))
  if (n >= MAX_FILES_PER_TRIP) throw new Error(`A trip can hold ${MAX_FILES_PER_TRIP} GPX files. Remove one first.`)
  const [row] = await db.insert(tripTracks).values({ tripYearId: tripId, name: title, data: clean, createdById: actorId }).returning({ id: tripTracks.id })
  await audit(actorId, 'map.track_add', { name: title, tracks: clean.tracks.length, waypoints: clean.waypoints.length })
  return row.id
}

export async function removeTripTrack(actorId: string, tripId: string, id: string) {
  const [gone] = await db.delete(tripTracks).where(and(eq(tripTracks.id, id), eq(tripTracks.tripYearId, tripId))).returning({ name: tripTracks.name })
  if (gone) await audit(actorId, 'map.track_remove', { name: gone.name })
}
