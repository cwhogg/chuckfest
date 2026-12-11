import { requireMember } from '@/server/session'
import { getActiveTrip } from '@/server/trips'
import { listTripTracks } from '@/server/tracks'
import { TracksMapLazy } from '@/components/trail-map/tracks-map-lazy'

export const metadata = { title: 'Map' }

/** The map for every member: one big map with the tracks the admins have shared. */
export default async function MapPage() {
  await requireMember()
  const trip = await getActiveTrip()
  const files = trip ? await listTripTracks(trip.id) : []
  return (
    <>
      <h1 className="sr-only">Map</h1>
      <p className="mb-3 rounded-xl border-2 border-gold bg-gold-soft px-4 py-3 text-center font-display text-xl font-bold leading-tight text-bark sm:mb-4 sm:py-4 sm:text-3xl">
        Downloadable map for Chuckfest {trip?.year ?? new Date().getFullYear() + 1} coming!
      </p>
      <TracksMapLazy files={files.map((f) => ({ id: f.id, name: f.name, data: f.data }))} />
    </>
  )
}
