import 'server-only'
import { asc, desc, eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { pastTrips, tripTracks, tripYears } from '@/db/schema'
import { cleanGpxData } from '@/lib/gpx'
import { trackFileTitle } from '@/lib/track-files'
import { cleanTrackLabel, type TrackLabel, type TrackYear } from '@/lib/track-labels'
import { audit } from './trips'

/** Room for every year's hikes: the walk in, the day hikes, and a few spares. */
const MAX_FILES = 200

/**
 * Every shared track file, newest trip first. Tracks are a library for the whole group, not
 * only the trip being planned: each carries the year and place it is from.
 */
export async function listTracks() {
  return db.select().from(tripTracks).orderBy(sql`${tripTracks.year} desc nulls last`, asc(tripTracks.location), asc(tripTracks.createdAt))
}

/**
 * Share a track file's tracks with everyone. `data` comes from a browser (which read the file,
 * whatever its format), so it is checked again here. `tripId` is the trip being planned when
 * it was shared; the label says which Chuckfest the tracks are actually from.
 */
export async function addTripTrack(actorId: string, tripId: string, name: string, data: unknown, label: Partial<TrackLabel> = {}) {
  const clean = cleanGpxData(data)
  const { year, location } = cleanTrackLabel(label)
  const title = trackFileTitle(name).slice(0, 100) || 'Tracks'
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(tripTracks)
  if (n >= MAX_FILES) throw new Error(`The map can hold ${MAX_FILES} track files. Remove one first.`)
  const [row] = await db.insert(tripTracks).values({ tripYearId: tripId, name: title, year, location, data: clean, createdById: actorId }).returning({ id: tripTracks.id })
  await audit(actorId, 'map.track_add', { name: title, year, location, tracks: clean.tracks.length, waypoints: clean.waypoints.length })
  return row.id
}

/** Change which year and place a shared file is labelled with. */
export async function labelTrack(actorId: string, id: string, label: Partial<TrackLabel>) {
  const { year, location } = cleanTrackLabel(label)
  const [row] = await db.update(tripTracks).set({ year, location }).where(eq(tripTracks.id, id)).returning({ name: tripTracks.name })
  if (!row) throw new Error('That track file is no longer on the map.')
  await audit(actorId, 'map.track_label', { name: row.name, year, location })
}

export async function removeTripTrack(actorId: string, id: string) {
  const [gone] = await db.delete(tripTracks).where(eq(tripTracks.id, id)).returning({ name: tripTracks.name })
  if (gone) await audit(actorId, 'map.track_remove', { name: gone.name })
}

/** The years a track can be from, newest first, each with where that Chuckfest was when known. */
export async function trackYears(): Promise<TrackYear[]> {
  const [past, planned] = await Promise.all([
    db.select({ year: pastTrips.year, location: pastTrips.locationName }).from(pastTrips).orderBy(desc(pastTrips.year)),
    db.select({ year: tripYears.year }).from(tripYears),
  ])
  const byYear = new Map<number, string | null>()
  for (const t of planned) byYear.set(t.year, null)
  for (const t of past) byYear.set(t.year, t.location ?? byYear.get(t.year) ?? null)
  return [...byYear.entries()].map(([year, location]) => ({ year, location })).sort((a, b) => b.year - a.year)
}
