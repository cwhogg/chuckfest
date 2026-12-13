import { Fragment } from 'react'
import Link from 'next/link'
import { ExternalLink } from 'lucide-react'
import { requireMember } from '@/server/session'
import { listPastTrips, memberStats } from '@/server/history'
import { listTracks } from '@/server/tracks'
import { previewsByYear } from '@/lib/track-preview'
import { TripTrackMap } from '@/components/trail-map/trip-track-map'
import { Card, Empty, PageHeader } from '@/components/ui'
import { rangeLabel } from '@/lib/dates'
import { TIERS, difficulty } from '@/lib/shenandoah'
import { DifficultyBadge } from '@/components/difficulty-badge'

export const metadata = { title: 'History' }

export default async function HistoryPage() {
  await requireMember()
  const [trips, files] = await Promise.all([listPastTrips(), listTracks()])
  // Each trip's map shows the track files labelled with its year (Admin, Map).
  const maps = previewsByYear(files)
  const stats = memberStats(trips)
  const totalMiles = trips.reduce((n, t) => n + (t.trip.hikeMiles ?? 0) * 2, 0)
  const first = trips.at(-1)?.trip.year

  return (
    <div>
      <PageHeader
        title="History"
        subtitle={trips.length ? `${trips.length} trips since ${first}, about ${Math.round(totalMiles)} trail miles round trip.` : undefined}
      />
      {!trips.length && <Empty>No past trips yet.</Empty>}

      <ol className="relative space-y-4 border-l-2 border-line pl-5 sm:ml-2">
        {trips.map(({ trip, siteName, attendees, dayHikes }) => {
          const hikeIn = difficulty(trip.hikeMiles, trip.elevationGainFt, trip.campElevationFt)
          const tracks = maps.get(trip.year)
          return (
          <li key={trip.id} className="relative">
            <span className="absolute -left-[27px] top-5 h-3 w-3 rounded-full border-2 border-paper bg-bark" aria-hidden />
            <Card className="overflow-hidden p-0">
              <div className="sm:flex">
                {trip.coverPhotoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={trip.coverPhotoUrl} alt="" className="h-44 w-full object-cover sm:h-auto sm:w-56" loading="lazy" />
                )}
                <div className="p-4 sm:p-5">
                  <p className="text-sm font-semibold text-muted">
                    {trip.year}
                    {trip.startDate && trip.endDate ? ` · ${rangeLabel({ startDate: trip.startDate, endDate: trip.endDate })}` : ''}
                  </p>
                  <h2 className="text-xl font-semibold">
                    {trip.siteId ? (
                      <Link href={`/sites/${trip.siteId}`} className="hover:underline">
                        {trip.locationName ?? siteName}
                      </Link>
                    ) : (
                      trip.locationName
                    )}
                  </h2>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                    {hikeIn && <DifficultyBadge value={hikeIn} />}
                    <span>
                      {[
                        trip.hikeMiles != null && `${trip.hikeMiles} mi in`,
                        trip.elevationGainFt != null && `${trip.elevationGainFt.toLocaleString()} ft gain`,
                        trip.campElevationFt != null && `camp at ${trip.campElevationFt.toLocaleString()} ft`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </p>
                  {(trip.campground || dayHikes.length > 0) && (
                    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
                      {trip.campground && (
                        <>
                          <dt className="text-muted">First night</dt>
                          <dd>{trip.campground}</dd>
                        </>
                      )}
                      {dayHikes.map((h, i) => {
                        const score = difficulty(h.miles, h.gainFt, h.highPointFt)
                        return (
                          <Fragment key={h.id}>
                            <dt className="text-muted">{i === 0 ? (dayHikes.length > 1 ? 'Day hikes' : 'Day hike') : <span className="sr-only">Day hike</span>}</dt>
                            <dd className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span>
                                {[h.name, h.miles != null && `${h.miles} mi`, h.gainFt != null && `${h.gainFt.toLocaleString()} ft gain`].filter(Boolean).join(' · ')}
                              </span>
                              {score && <DifficultyBadge value={score} />}
                            </dd>
                          </Fragment>
                        )
                      })}
                    </dl>
                  )}
                  {trip.notes && <p className="mt-2 text-[15px]">{trip.notes}</p>}
                  {attendees.length > 0 && <p className="mt-2 text-sm">{attendees.map((a) => a.name.split(' ')[0]).join(', ')}</p>}
                  {trip.albumUrl && (
                    <a href={trip.albumUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-lake">
                      Photo album <ExternalLink size={14} />
                    </a>
                  )}
                  {trip.coverPhotoUrl && trip.coverPhotoCredit && (
                    <p className="mt-2 text-xs text-muted">
                      Photo:{' '}
                      {trip.coverPhotoCreditUrl ? (
                        <a href={trip.coverPhotoCreditUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                          {trip.coverPhotoCredit}
                        </a>
                      ) : (
                        trip.coverPhotoCredit
                      )}
                    </p>
                  )}
                </div>
              </div>
              {tracks && <TripTrackMap year={trip.year} place={trip.locationName ?? siteName} preview={tracks} />}
            </Card>
          </li>
          )
        })}
      </ol>

      {trips.length > 0 && (
        <section className="mt-8" aria-labelledby="difficulty-key">
          <h2 id="difficulty-key" className="mb-2 text-lg font-semibold">
            How difficulty is scored
          </h2>
          <Card className="text-sm">
            <p>
              The Shenandoah score is the square root of twice the miles times the feet of gain. Above 8,000 ft it is raised by 10%, plus 5% for every 1,000
              ft higher: the camp elevation for a hike in, the high point for a day hike.
            </p>
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
              {TIERS.map((t) => (
                <li key={t.tier} className="flex items-center gap-1.5">
                  <DifficultyBadge value={{ score: t.from, tier: t.tier, label: t.label, adjusted: true, multiplier: 1 }} scoreless />
                  <span className="text-muted">{t.range}</span>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}

      {stats.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-lg font-semibold">The crew</h2>
          <div className="overflow-x-auto rounded-xl border border-line bg-card">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2 text-right">Trips</th>
                  <th className="px-3 py-2 text-right">Trail miles</th>
                  <th className="px-3 py-2 text-right">Gain (ft)</th>
                  <th className="px-3 py-2 text-right">Streak</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {stats.map((s) => (
                  <tr key={s.memberId}>
                    <td className="px-3 py-2 font-semibold">{s.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{s.trips}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{s.miles}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{s.gainFt.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{s.streak} yr</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">
            Trail miles count the hike in and out. Gain counts the hike in. Day hikes are not included.
          </p>
        </section>
      )}
    </div>
  )
}
