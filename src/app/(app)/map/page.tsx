import { requireMember } from '@/server/session'
import { getActiveTrip } from '@/server/trips'
import { listTracks } from '@/server/tracks'
import { getTripMap, tripMapAudience } from '@/server/trip-map'
import { TracksMapLazy } from '@/components/trail-map/tracks-map-lazy'
import { reportTripMap } from './actions'

export const metadata = { title: 'Map' }

/**
 * The map for every member: one big map with the tracks the admins have shared, from every
 * year, each labelled with its year and place. For the people
 * the trail tools are switched on for (admins only while they are being tried out), it also
 * saves the trip area to the phone and shows where you are.
 */
export default async function MapPage() {
  const member = await requireMember()
  const trip = await getActiveTrip()
  const isAdmin = member.role === 'admin'
  const [files, tripMap, audience] = await Promise.all([listTracks(), trip ? getTripMap(trip.id) : null, tripMapAudience()])
  const field = isAdmin || audience === 'everyone'
  return (
    <>
      <h1 className="sr-only">Map</h1>
      {field ? (
        isAdmin &&
        audience === 'admins' && (
          <p className="mb-3 rounded-lg border border-gold bg-gold-soft px-3 py-2 text-sm text-bark">
            You are trying out the offline map and location. Only admins see these two buttons; members still see the &ldquo;coming&rdquo; note.
          </p>
        )
      ) : (
        <p className="mb-3 rounded-xl border-2 border-gold bg-gold-soft px-4 py-3 text-center font-display text-xl font-bold leading-tight text-bark sm:mb-4 sm:py-4 sm:text-3xl">
          Downloadable map for Chuckfest {trip?.year ?? new Date().getFullYear() + 1} coming!
        </p>
      )}
      <TracksMapLazy files={files.map((f) => ({ id: f.id, name: f.name, year: f.year, location: f.location, data: f.data }))} field={field ? { tripMap, isAdmin, report: reportTripMap } : undefined} />
    </>
  )
}
