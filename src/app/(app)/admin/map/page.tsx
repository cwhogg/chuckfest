import { requireAdmin } from '@/server/session'
import { getActiveTrip, getBackups, getVotes } from '@/server/trips'
import { getSite, listSites } from '@/server/sites'
import { listTracks, trackYears } from '@/server/tracks'
import { getTripMap, tripMapAudience, tripMapReadiness } from '@/server/trip-map'
import { TrailMapLazy } from '@/components/trail-map/trail-map-lazy'
import { clearTripArea, relabelTracks, setTripArea, setTripAudience, shareTracks, unshareTracks } from './actions'

export const metadata = { title: 'Admin · Map' }

/**
 * The admins' planning map: the candidate sites, fire, snow and boundary layers, a hiking
 * base map, the trip's GPX tracks, live location, and areas saved for use with no signal.
 */
export default async function AdminMapPage() {
  await requireAdmin()
  const trip = await getActiveTrip()
  const [files, years, site, sites, votes, backups, tripMap, audience, phones] = await Promise.all([
    listTracks(),
    trackYears(),
    trip?.siteId ? getSite(trip.siteId) : null,
    listSites(),
    trip ? getVotes(trip.id) : [],
    trip ? getBackups(trip.id) : [],
    trip ? getTripMap(trip.id) : null,
    tripMapAudience(),
    trip ? tripMapReadiness(trip.id) : [],
  ])
  return (
    <>
      <h1 className="sr-only">Planning map</h1>
      <TrailMapLazy
        shared={files.map((f) => ({ id: f.id, name: f.name, year: f.year, location: f.location, data: f.data }))}
        years={years}
        tripYear={trip?.year ?? null}
        relabel={relabelTracks}
        sites={sites
          .filter((s) => s.latitude != null && s.longitude != null)
          .map((s) => ({
            id: s.id,
            name: s.name,
            lon: s.longitude!,
            lat: s.latitude!,
            totalScore: s.totalScore,
            votes: votes.filter((v) => v.siteId === s.id).length,
            highlight: trip?.siteId === s.id ? ('chosen' as const) : backups.some((b) => b.site.id === s.id) ? ('backup' as const) : undefined,
          }))}
        canShare={!!trip}
        focus={site?.latitude != null && site.longitude != null ? { lon: site.longitude, lat: site.latitude } : null}
        tripLabel={trip ? `Chuckfest ${trip.year}` : 'Chuckfest'}
        share={shareTracks}
        unshare={unshareTracks}
        tripArea={
          trip
            ? {
                current: tripMap,
                audience,
                phones: phones.map((p) => ({ name: p.name, status: p.status, provenOffline: p.provenOffline, installed: p.installed, device: p.device, at: p.at.toISOString() })),
                setArea: setTripArea,
                clearArea: clearTripArea,
                setAudience: setTripAudience,
              }
            : null
        }
      />
    </>
  )
}
