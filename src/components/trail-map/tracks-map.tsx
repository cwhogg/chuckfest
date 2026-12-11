'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { unionBbox } from '@/lib/geo'
import { gpxBbox, type GpxData } from '@/lib/gpx'
import { addMapIcons } from './icons'
import { MAP_ATTRIBUTION, setUpMapLoading } from './protocol'
import { TRACKS_BELOW, TRACK_COLORS, trailMapStyle } from './style'
import { FILL_CLASSES, useFillBelow } from './use-fill'

const SIERRA: [number, number] = [-119.2, 37.7]

/**
 * The map every member sees: the hiking base map with the tracks the admins have shared,
 * and nothing to operate beyond moving and zooming. The planning tools (layers, GPX files,
 * location, saving for offline) are on the admins' map.
 */
export function TracksMap({ files }: { files: { id: string; name: string; data: GpxData }[] }) {
  const anchor = useRef<HTMLDivElement>(null)
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const [loaded, setLoaded] = useState(false)
  useFillBelow(anchor)

  const tracks = useMemo(
    () => files.flatMap((file) => file.data.tracks.map((track, i) => ({ key: `${file.id}:${i}`, track }))).map((t, i) => ({ ...t, color: TRACK_COLORS[i % TRACK_COLORS.length] })),
    [files],
  )
  const box = useMemo(() => unionBbox(files.map((f) => gpxBbox(f.data))), [files])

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
        properties: { color: t.color },
        geometry: { type: 'MultiLineString', coordinates: t.track.lines.map((l) => l.map(([lon, lat]) => [lon, lat])) },
      })),
    })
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

  return (
    <div ref={anchor}>
      <div className={FILL_CLASSES}>
        <div ref={el} className="h-full w-full bg-[#f1efe4]" role="application" aria-label="Map of the tracks shared for the trip" />
        {tracks.length > 0 && (
          <ul aria-label="Tracks on the map" className="absolute left-3 top-3 z-10 max-w-[75%] space-y-1 rounded-lg border border-line bg-card/95 px-3 py-2 text-sm shadow-sm">
            {tracks.map((t) => (
              <li key={t.key} className="flex items-baseline gap-2">
                <span aria-hidden className="h-1.5 w-6 shrink-0 -translate-y-0.5 rounded-full" style={{ backgroundColor: t.color }} />
                <span className="font-semibold leading-snug text-ink">{t.track.name}</span>
                <span className="shrink-0 text-muted">{t.track.stats.miles} mi</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
