import { requireMember } from '@/server/session'
import { getActiveTrip } from '@/server/trips'
import { getSite } from '@/server/sites'
import { listTripTracks } from '@/server/tracks'
import { TrailMapLazy } from '@/components/trail-map/trail-map-lazy'
import { shareTracks, unshareTracks } from './actions'

export const metadata = { title: 'Map' }

export default async function MapPage() {
  const member = await requireMember()
  const trip = await getActiveTrip()
  const [files, site] = await Promise.all([trip ? listTripTracks(trip.id) : [], trip?.siteId ? getSite(trip.siteId) : null])
  return (
    <>
      <h1 className="sr-only">Trail map</h1>
      <TrailMapLazy
        shared={files.map((f) => ({ id: f.id, name: f.name, data: f.data }))}
        canShare={member.role === 'admin' && !!trip}
        focus={site?.latitude != null && site.longitude != null ? { lon: site.longitude, lat: site.latitude } : null}
        tripLabel={trip ? `Chuckfest ${trip.year}` : 'Chuckfest'}
        share={shareTracks}
        unshare={unshareTracks}
      />
    </>
  )
}
