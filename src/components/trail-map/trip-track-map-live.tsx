'use client'

import { useEffect, useRef } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { TracksPreview } from '@/lib/track-preview'
import { addMapIcons } from './icons'
import { MAP_ATTRIBUTION, setUpMapLoading } from './protocol'
import { TRACKS_BELOW, TRACK_COLORS, trailMapStyle } from './style'

/**
 * The drawn part of a trip's small map: the hiking map framed on that trip's tracks. It is a
 * picture, not a map to move around: a page of these is scrolled with a finger, and a map
 * that took the finger would trap the page. The big map is one tap away.
 */
export default function TripTrackMapLive({ preview }: { preview: TracksPreview }) {
  const el = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!el.current) return
    const [w, s, e, n] = preview.bbox
    const m = new maplibregl.Map({
      container: el.current,
      style: trailMapStyle({ ...setUpMapLoading(), attribution: MAP_ATTRIBUTION }),
      bounds: [
        [w, s],
        [e, n],
      ],
      // More room at the top, where the "Open in Map" label sits.
      fitBoundsOptions: { padding: { top: 52, bottom: 30, left: 30, right: 30 }, maxZoom: 14 },
      minZoom: 6,
      maxZoom: 17,
      interactive: false,
      attributionControl: { compact: true },
    })
    m.on('styleimagemissing', () => addMapIcons(m))
    m.on('load', () => {
      addMapIcons(m)
      m.addSource('tracks', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: preview.tracks.map((t, i) => ({ type: 'Feature', properties: { color: TRACK_COLORS[i % TRACK_COLORS.length] }, geometry: { type: 'MultiLineString', coordinates: t.lines } })),
        },
      })
      m.addSource('waypoints', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: preview.waypoints.map((p) => ({ type: 'Feature', properties: { name: p.name }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })) },
      })
      m.addLayer({ id: 'track-casing', type: 'line', source: 'tracks', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 6, 'line-opacity': 0.9 } }, TRACKS_BELOW)
      m.addLayer({ id: 'track-line', type: 'line', source: 'tracks', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 3.25 } }, TRACKS_BELOW)
      m.addLayer({ id: 'waypoint', type: 'circle', source: 'waypoints', paint: { 'circle-radius': 5.5, 'circle-color': '#f2b01e', 'circle-stroke-color': '#14231b', 'circle-stroke-width': 2 } })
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
    })
    const ro = new ResizeObserver(() => m.resize())
    ro.observe(el.current)
    return () => {
      ro.disconnect()
      m.remove()
    }
  }, [preview])

  return <div ref={el} className="h-full w-full" />
}
