'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { Crosshair, LocateFixed } from 'lucide-react'
import { cn } from '@/components/ui'
import { unionBbox } from '@/lib/geo'
import { ForegroundGps, type GpsState } from '@/lib/gps'
import { trackLabel } from '@/lib/track-labels'
import type { TripMap, TripMapReport } from '@/lib/trip-map'
import { gpxBbox, type GpxData } from '@/lib/gpx'
import { addMapIcons } from './icons'
import { MAP_ATTRIBUTION, setUpMapLoading } from './protocol'
import { TRACKS_BELOW, TRACK_COLORS, trailMapStyle } from './style'
import { addTrackLabelLayers, trackTagFeatures } from './track-annotations'
import { TripMapSaver } from './trip-map-saver'
import { FILL_CLASSES, useFillBelow } from './use-fill'

const SIERRA: [number, number] = [-119.2, 37.7]
const GPS_NOTE_KEY = 'cf-gps-note-seen'

/** A circle of `meters` around a point, for the ring that shows how sure the phone is of where it is. */
function ring(lon: number, lat: number, meters: number): [number, number][] {
  const dLat = meters / 111_320
  const dLon = dLat / Math.max(0.2, Math.cos((lat * Math.PI) / 180))
  return Array.from({ length: 49 }, (_, i) => [lon + dLon * Math.cos((i / 48) * 2 * Math.PI), lat + dLat * Math.sin((i / 48) * 2 * Math.PI)])
}

/**
 * The map every member sees: the hiking base map with the tracks the admins have shared.
 * With `field` set it is also the map for the trail: one button saves the trip area to the
 * phone, and another shows where you are. The planning tools (layers, GPX files, drawing an
 * area to save) stay on the admins' map.
 */
export function TracksMap({
  files,
  field,
}: {
  files: { id: string; name: string; year: number | null; location: string | null; data: GpxData }[]
  /** The trail tools, for the people they are switched on for. */
  field?: { tripMap: TripMap | null; isAdmin: boolean; report: (r: TripMapReport) => Promise<unknown> }
}) {
  const anchor = useRef<HTMLDivElement>(null)
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const [loaded, setLoaded] = useState(false)
  const gps = useRef<ForegroundGps | null>(null)
  const follow = useRef(false)
  const [gpsState, setGpsState] = useState<GpsState>({ status: 'off', fix: null, message: null })
  const [gpsNote, setGpsNote] = useState(false)
  const [shownOffline, setShownOffline] = useState(false)
  useFillBelow(anchor)

  const tracks = useMemo(
    () =>
      files
        .flatMap((file) => file.data.tracks.map((track, i) => ({ key: `${file.id}:${i}`, fileId: file.id, label: trackLabel(file) ?? '', track })))
        .map((t, i) => ({ ...t, color: TRACK_COLORS[i % TRACK_COLORS.length] })),
    [files],
  )
  const allBox = useMemo(() => unionBbox(files.map((f) => gpxBbox(f.data))), [files])
  // Arriving from a past trip's small map (/map#year-2025), the page opens on that year's tracks.
  const [focusYear] = useState(() => {
    const asked = typeof window === 'undefined' ? null : /^#year-(\d{4})$/.exec(window.location.hash)
    return asked ? Number(asked[1]) : null
  })
  const focusBox = useMemo(() => (focusYear == null ? null : unionBbox(files.filter((f) => f.year === focusYear).map((f) => gpxBbox(f.data)))), [files, focusYear])
  // Otherwise, with a trip map set, it opens on the trip; failing that, on every track there is.
  const tripBox = field?.tripMap?.bbox
  const box = focusBox ?? tripBox ?? allBox
  // Tracks listed under the Chuckfest they are from, newest first (the order they arrive in).
  const groups = useMemo(() => files.map((file) => ({ id: file.id, label: trackLabel(file) ?? file.name, tracks: tracks.filter((t) => t.fileId === file.id) })).filter((g) => g.tracks.length), [files, tracks])

  useEffect(() => {
    if (!el.current || map.current) return
    const m = new maplibregl.Map({
      container: el.current,
      style: trailMapStyle({ ...setUpMapLoading(), attribution: MAP_ATTRIBUTION }),
      center: SIERRA,
      zoom: 7,
      minZoom: 6,
      maxZoom: 17,
      attributionControl: { compact: true },
      pitchWithRotate: false,
      touchPitch: false,
    })
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    m.addControl(new maplibregl.ScaleControl({ unit: 'imperial', maxWidth: 110 }), 'bottom-left')
    m.on('styleimagemissing', () => addMapIcons(m))
    m.on('load', () => {
      addMapIcons(m)
      m.addSource('tracks', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addSource('waypoints', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({ id: 'track-casing', type: 'line', source: 'tracks', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 6.5, 'line-opacity': 0.9 } }, TRACKS_BELOW)
      m.addLayer({ id: 'track-line', type: 'line', source: 'tracks', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 3.5 } }, TRACKS_BELOW)
      addTrackLabelLayers(m)
      m.addSource('me', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({ id: 'me-accuracy', type: 'fill', source: 'me', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#2563eb', 'fill-opacity': 0.14 } })
      m.addLayer({ id: 'me-dot', type: 'circle', source: 'me', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 7.5, 'circle-color': '#2563eb', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3 } })
      m.addLayer({ id: 'waypoint', type: 'circle', source: 'waypoints', paint: { 'circle-radius': 6, 'circle-color': '#f2b01e', 'circle-stroke-color': '#14231b', 'circle-stroke-width': 2 } })
      m.addLayer({
        id: 'waypoint-name',
        type: 'symbol',
        source: 'waypoints',
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-anchor': 'top', 'text-offset': [0, 0.8], 'text-max-width': 8, 'text-optional': true },
        paint: { 'text-color': '#14231b', 'text-halo-color': '#fbfaf4', 'text-halo-width': 1.6 },
      })
      const credits = el.current?.querySelector('.maplibregl-ctrl-attrib')
      credits?.classList.remove('maplibregl-compact-show')
      credits?.removeAttribute('open')
      setLoaded(true)
    })
    // The map finishing its drawing with no connection is the proof that the saved copy works.
    m.on('idle', () => {
      if (!navigator.onLine) setShownOffline(true)
    })
    // Moving the map by hand stops it following you.
    m.on('dragstart', () => {
      follow.current = false
    })
    map.current = m
    const ro = new ResizeObserver(() => m.resize())
    ro.observe(el.current)
    return () => {
      ro.disconnect()
      m.remove()
      map.current = null
    }
  }, [])

  useEffect(() => {
    const m = map.current
    if (!m || !loaded) return
    ;(m.getSource('tracks') as maplibregl.GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: tracks.map((t) => ({
        type: 'Feature',
        properties: { color: t.color, label: t.label },
        geometry: { type: 'MultiLineString', coordinates: t.track.lines.map((l) => l.map(([lon, lat]) => [lon, lat])) },
      })),
    })
    ;(m.getSource('track-tags') as maplibregl.GeoJSONSource).setData({ type: 'FeatureCollection', features: trackTagFeatures(files) })
    ;(m.getSource('waypoints') as maplibregl.GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: files.flatMap((f) => f.data.waypoints.map((w) => ({ type: 'Feature' as const, properties: { name: w.name }, geometry: { type: 'Point' as const, coordinates: [w.lon, w.lat] } }))),
    })
    if (box) {
      m.fitBounds(
        [
          [box[0], box[1]],
          [box[2], box[3]],
        ],
        { padding: { top: 60, bottom: 60, left: 40, right: 60 }, maxZoom: 14, animate: false },
      )
    }
  }, [loaded, tracks, files, box])

  // Location: only while this page is on screen, and never sent anywhere (see src/lib/gps.ts).
  useEffect(() => {
    const g = new ForegroundGps('geolocation' in navigator ? navigator.geolocation : undefined, document, window, setGpsState)
    gps.current = g
    return () => g.destroy()
  }, [])

  useEffect(() => {
    const m = map.current
    if (!m || !loaded) return
    const fix = gpsState.fix
    ;(m.getSource('me') as maplibregl.GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: fix
        ? [
            { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring(fix.lon, fix.lat, Math.min(fix.accuracyM, 2000))] } },
            { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [fix.lon, fix.lat] } },
          ]
        : [],
    })
    if (fix && follow.current) m.easeTo({ center: [fix.lon, fix.lat], zoom: Math.max(m.getZoom(), 14), duration: 600 })
  }, [gpsState, loaded])

  const locating = gpsState.status === 'on' || gpsState.status === 'waiting'
  const centerOnMe = () => {
    follow.current = true
    if (!locating) {
      // The first time on this phone, say what to expect before the dot appears.
      let seen = true
      try {
        seen = localStorage.getItem(GPS_NOTE_KEY) === 'yes'
      } catch {
        // Private browsing: show the note.
        seen = false
      }
      if (!seen) setGpsNote(true)
      return gps.current?.start()
    }
    const fix = gpsState.fix
    if (fix) map.current?.easeTo({ center: [fix.lon, fix.lat], zoom: Math.max(map.current.getZoom(), 14), duration: 600 })
  }
  const dismissGpsNote = () => {
    setGpsNote(false)
    try {
      localStorage.setItem(GPS_NOTE_KEY, 'yes')
    } catch {
      // Not remembered; it will show once more next time.
    }
  }
  const feet = gpsState.fix ? Math.round((gpsState.fix.accuracyM * 3.28084) / 10) * 10 : null

  return (
    <div ref={anchor}>
      <div className={FILL_CLASSES}>
        <div ref={el} className="h-full w-full bg-[#f1efe4]" role="application" aria-label="Map of the tracks shared for the trip" />
        {groups.length > 0 && (
          // Every year's tracks, each under its year and place. Folded away when there are many, so the map stays the main thing.
          <details open={tracks.length <= 4} className="absolute left-3 top-3 z-10 max-h-[55%] max-w-[78%] overflow-y-auto rounded-lg border border-line bg-card/95 px-3 py-2 text-sm shadow-sm sm:max-w-sm">
            <summary className="cursor-pointer font-semibold text-ink">
              Tracks on the map ({tracks.length})
            </summary>
            <ul className="mt-1.5 space-y-2">
              {groups.map((group) => (
                <li key={group.id}>
                  <p className="font-display text-[15px] font-semibold leading-snug text-bark">{group.label}</p>
                  <ul className="mt-0.5 space-y-0.5">
                    {group.tracks.map((t) => (
                      <li key={t.key} className="flex items-baseline gap-2">
                        <span aria-hidden className="h-1.5 w-6 shrink-0 -translate-y-0.5 rounded-full" style={{ backgroundColor: t.color }} />
                        <span className="leading-snug text-ink">{t.track.name}</span>
                        <span className="shrink-0 text-muted">{t.track.stats.miles} mi</span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </details>
        )}
        {field && (
          <>
            <TripMapSaver tripMap={field.tripMap} isAdmin={field.isAdmin} shownOffline={shownOffline} report={field.report} />
            <div className="absolute bottom-10 right-3 z-10 flex flex-col items-end gap-2">
              {gpsNote && (
                <div role="status" className="max-w-[16rem] rounded-xl border border-line bg-card p-3 text-sm text-ink shadow-lg">
                  <p>
                    Your phone finds you by GPS, which works with no signal, though the first fix can take a minute or more, and it is worse under trees and in canyons.
                  </p>
                  <button type="button" onClick={dismissGpsNote} className="mt-2 h-9 rounded-lg bg-pine px-3 text-sm font-semibold text-card">
                    Got it
                  </button>
                </div>
              )}
              {gpsState.message && <p className="max-w-[15rem] rounded-lg bg-card px-3 py-2 text-xs text-ink shadow">{gpsState.message}</p>}
              {gpsState.status === 'on' && feet != null && !gpsNote && (
                <p className="rounded-lg bg-card px-3 py-1.5 text-xs text-ink shadow">Accurate to about {feet < 30 ? 30 : feet.toLocaleString()} ft</p>
              )}
              {locating && (
                <button type="button" onClick={() => gps.current?.stop()} className="inline-flex h-10 items-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-ink shadow-sm">
                  Turn location off
                </button>
              )}
              <button
                type="button"
                onClick={centerOnMe}
                aria-label={locating ? 'Center on my location' : 'Show where I am'}
                aria-pressed={locating}
                className={cn(
                  'grid h-12 w-12 place-items-center rounded-full border shadow-md',
                  gpsState.status === 'on' ? 'border-[#2563eb] bg-[#2563eb] text-white' : 'border-line bg-card text-ink',
                  gpsState.status === 'waiting' && 'animate-pulse',
                )}
              >
                {locating ? <LocateFixed size={22} aria-hidden /> : <Crosshair size={22} aria-hidden />}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
