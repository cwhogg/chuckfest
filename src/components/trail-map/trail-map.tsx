'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { CloudDownload, Crosshair, Layers, LocateFixed, Route, Trash2, WifiOff, X } from 'lucide-react'
import type { ActionResult } from '@/server/result'
import { Button, cn, inputClass } from '@/components/ui'
import { DifficultyBadge } from '@/components/difficulty-badge'
import { bboxOf, bboxSizeMiles, padBbox, unionBbox, type Bbox } from '@/lib/geo'
import { gpxBbox, statsLine, trackDifficulty, type GpxData } from '@/lib/gpx'
import { TRACK_FILE_ACCEPT, TRACK_FILE_KINDS, readTrackFile, trackFileTitle } from '@/lib/track-files'
import { trackLabel, type TrackLabel, type TrackYear } from '@/lib/track-labels'
import { ForegroundGps, type GpsState } from '@/lib/gps'
import { LAYER_GROUPS, MAP_LAYERS, swatch } from '@/lib/map-layers'
import { formatBytes, planCount, planDownload, planProblem, type SavedRegion } from '@/lib/offline-map'
import { addMapIcons } from './icons'
import { listLocalFiles, removeLocalFile, saveLocalFile, type LocalFile } from './local-tracks'
import { Overlays } from './overlays'
import { deleteRegion, downloadRegion, listRegions, offlineSupported, saveShell, shellSaved, type Progress } from './offline'
import { TrackLabelForm, addTrackLabelLayers, trackTagFeatures } from './track-annotations'
import { TripAreaAdmin, type TripAreaTools } from './trip-area-admin'
import { MAP_ATTRIBUTION, setUpMapLoading } from './protocol'
import { TRACKS_BELOW, TRACK_COLORS, trailMapStyle } from './style'
import { FILL_CLASSES, useFillBelow } from './use-fill'

export type SharedFile = { id: string; name: string; year: number | null; location: string | null; data: GpxData }
type MapFile = SharedFile & { local: boolean }
/** A candidate site, as a pin: colored by its score, sized by its votes. */
export type SitePin = { id: string; name: string; lon: number; lat: number; totalScore: number | null; votes: number; highlight?: 'chosen' | 'backup' }

const HIDDEN_KEY = 'cf-map-hidden'
const LAYERS_KEY = 'cf-map-layers'
const SITES_KEY = 'cf-map-sites'
/** How far around the trip's tracks an offline area reaches. */
const BUFFER_MILES = 3
const SIERRA: [number, number] = [-119.2, 37.7]

const readHidden = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

const readLayers = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null')
    if (Array.isArray(v)) return v.filter((id) => MAP_LAYERS.some((l) => l.id === id))
  } catch {}
  return MAP_LAYERS.filter((l) => l.defaultOn).map((l) => l.id)
}

function pinColor(site: SitePin) {
  if (site.highlight === 'chosen') return '#f2b01e'
  const score = site.totalScore ?? 0
  return score >= 75 ? '#1f5135' : score >= 68 ? '#24678a' : '#647068'
}

/** A circle on the ground, for the accuracy ring around the location dot. */
function ring(lon: number, lat: number, meters: number): [number, number][] {
  const dLat = meters / 111_320
  const dLon = dLat / Math.cos((lat * Math.PI) / 180)
  return Array.from({ length: 49 }, (_, i) => {
    const a = (i / 48) * Math.PI * 2
    return [lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]
  })
}

export function TrailMap({
  shared,
  sites,
  canShare,
  focus,
  tripLabel,
  share,
  unshare,
  relabel,
  years,
  tripYear,
  tripArea,
}: {
  shared: SharedFile[]
  sites: SitePin[]
  canShare: boolean
  /** Where the map opens when there are no tracks: the chosen site, if there is one. */
  focus: { lon: number; lat: number } | null
  tripLabel: string
  share: (name: string, data: unknown, label: TrackLabel) => Promise<ActionResult<unknown>>
  unshare: (id: string) => Promise<ActionResult<unknown>>
  relabel: (id: string, label: TrackLabel) => Promise<ActionResult<unknown>>
  /** The years a track can be from, with where each Chuckfest was. */
  years: TrackYear[]
  /** The year being planned, when there is one. */
  tripYear: number | null
  /** Setting the one area every member saves from the Map tab; absent when no trip is being planned. */
  tripArea: TripAreaTools | null
}) {
  const anchor = useRef<HTMLDivElement>(null)
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const overlays = useRef<Overlays | null>(null)
  const gps = useRef<ForegroundGps | null>(null)
  const follow = useRef(false)
  const fitted = useRef(false)
  const [loaded, setLoaded] = useState(false)
  const [panel, setPanel] = useState<'layers' | 'tracks' | 'offline' | null>(null)
  const [layers, setLayers] = useState<string[]>(readLayers)
  const [showSites, setShowSites] = useState(() => localStorage.getItem(SITES_KEY) !== 'off')
  const [layerNotes, setLayerNotes] = useState<Record<string, string>>({})
  const [localFiles, setLocalFiles] = useState<LocalFile[]>([])
  // This component only ever runs in the browser (see trail-map-lazy.tsx), so it can read the device straight away.
  const [hidden, setHidden] = useState<string[]>(readHidden)
  const [showWaypoints, setShowWaypoints] = useState(true)
  const [gpsState, setGpsState] = useState<GpsState>({ status: 'off', fix: null, message: null })
  const [online, setOnline] = useState(() => navigator.onLine)
  const [fileNote, setFileNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  // A file that has been read and is waiting for its year and place before it is shared.
  const [pending, setPending] = useState<{ name: string; data: GpxData } | null>(null)
  const [editing, setEditing] = useState<string | null>(null)

  // --- Tracks: the trip's shared files, then files opened on this device -------------------
  const files: MapFile[] = useMemo(
    () => [...shared.map((f) => ({ ...f, local: false })), ...localFiles.map((f) => ({ id: f.id, name: f.name, year: null, location: null, data: f.data, local: true }))],
    [shared, localFiles],
  )
  const tracks = useMemo(
    () =>
      files
        .flatMap((file) => file.data.tracks.map((track, i) => ({ key: `${file.id}:${i}`, fileId: file.id, label: trackLabel(file) ?? '', track })))
        .map((t, i) => ({ ...t, color: TRACK_COLORS[i % TRACK_COLORS.length] })),
    [files],
  )
  const allBbox = useMemo(() => unionBbox(files.map((f) => gpxBbox(f.data))), [files])

  useEffect(() => {
    listLocalFiles().then(setLocalFiles).catch(() => {})
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  // After a new version of the app is released, bring the copy saved for offline use up to date.
  useEffect(() => {
    if (!loaded || !navigator.onLine || !listRegions().length) return
    const timer = setTimeout(() => void saveShell(), 4000)
    return () => clearTimeout(timer)
  }, [loaded])

  // --- The map ---------------------------------------------------------------------------
  useEffect(() => {
    if (!el.current || map.current) return
    const m = new maplibregl.Map({
      container: el.current,
      style: trailMapStyle({ ...setUpMapLoading(), attribution: MAP_ATTRIBUTION }),
      center: focus ? [focus.lon, focus.lat] : SIERRA,
      zoom: focus ? 12 : 7,
      minZoom: 6,
      maxZoom: 17,
      attributionControl: { compact: true },
      // Two fingers to tilt is easy to do by accident on a trail; the map stays flat.
      pitchWithRotate: false,
      touchPitch: false,
    })
    m.addControl(new maplibregl.NavigationControl({ showCompass: true, visualizePitch: false }), 'top-right')
    m.addControl(new maplibregl.ScaleControl({ unit: 'imperial', maxWidth: 110 }), 'bottom-left')
    m.on('styleimagemissing', () => addMapIcons(m))
    m.on('load', () => {
      addMapIcons(m)
      m.addSource('tracks', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addSource('waypoints', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addSource('me', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addSource('sites', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      // The outline of the trip map: the area every member saves from the Map tab.
      m.addSource('trip-area', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({ id: 'trip-area', type: 'line', source: 'trip-area', paint: { 'line-color': '#14231b', 'line-width': 2, 'line-dasharray': [3, 2] } })
      m.addLayer({ id: 'track-casing', type: 'line', source: 'tracks', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 6.5, 'line-opacity': 0.9 } }, TRACKS_BELOW)
      m.addLayer({ id: 'track-line', type: 'line', source: 'tracks', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 3.5 } }, TRACKS_BELOW)
      addTrackLabelLayers(m)
      m.addLayer({ id: 'waypoint', type: 'circle', source: 'waypoints', paint: { 'circle-radius': 6, 'circle-color': '#f2b01e', 'circle-stroke-color': '#14231b', 'circle-stroke-width': 2 } })
      m.addLayer({
        id: 'waypoint-name',
        type: 'symbol',
        source: 'waypoints',
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-anchor': 'top', 'text-offset': [0, 0.8], 'text-max-width': 8, 'text-optional': true },
        paint: { 'text-color': '#14231b', 'text-halo-color': '#fbfaf4', 'text-halo-width': 1.6 },
      })
      m.addLayer({
        id: 'site-pin',
        type: 'circle',
        source: 'sites',
        paint: { 'circle-radius': ['get', 'radius'], 'circle-color': ['get', 'color'], 'circle-stroke-color': ['get', 'ring'], 'circle-stroke-width': ['get', 'ringWidth'], 'circle-opacity': 0.95 },
      })
      m.addLayer({
        id: 'site-name',
        type: 'symbol',
        source: 'sites',
        minzoom: 8.5,
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-anchor': 'top', 'text-offset': [0, 0.9], 'text-max-width': 8, 'text-optional': true },
        paint: { 'text-color': '#14231b', 'text-halo-color': '#fbfaf4', 'text-halo-width': 1.6 },
      })
      m.on('click', 'site-pin', (e) => {
        const f = e.features?.[0]
        if (!f || f.geometry.type !== 'Point') return
        const box = document.createElement('div')
        const title = document.createElement('strong')
        title.textContent = String(f.properties.name)
        const facts = document.createElement('div')
        facts.textContent = String(f.properties.facts)
        const link = document.createElement('a')
        link.href = `/sites/${f.properties.id}`
        link.textContent = 'View site'
        link.style.cssText = 'color:#24678a;font-weight:600'
        box.append(title, facts, link)
        new maplibregl.Popup({ offset: 12, maxWidth: '240px' }).setLngLat(f.geometry.coordinates as [number, number]).setDOMContent(box).addTo(m)
      })
      for (const layer of ['site-pin', 'waypoint']) {
        m.on('mouseenter', layer, () => (m.getCanvas().style.cursor = 'pointer'))
        m.on('mouseleave', layer, () => (m.getCanvas().style.cursor = ''))
      }
      // Planning layers sit beneath the trip's tracks.
      overlays.current = new Overlays(m, 'track-casing', (id, note) => setLayerNotes((cur) => ({ ...cur, [id]: note ?? '' })))
      m.addLayer({ id: 'me-accuracy', type: 'fill', source: 'me', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#2563eb', 'fill-opacity': 0.14 } })
      m.addLayer({ id: 'me-dot', type: 'circle', source: 'me', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 7.5, 'circle-color': '#2563eb', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3 } })
      m.on('click', 'waypoint', (e) => {
        const f = e.features?.[0]
        if (!f || f.geometry.type !== 'Point') return
        const box = document.createElement('div')
        const title = document.createElement('strong')
        title.textContent = String(f.properties.name ?? 'Waypoint')
        box.append(title)
        for (const line of [f.properties.note, f.properties.ele]) {
          if (!line) continue
          const p = document.createElement('div')
          p.textContent = String(line)
          box.append(p)
        }
        new maplibregl.Popup({ offset: 12, maxWidth: '260px' }).setLngLat(f.geometry.coordinates as [number, number]).setDOMContent(box).addTo(m)
      })
      // Dragging the map means "stop following me".
      m.on('dragstart', () => (follow.current = false))
      // The credits start folded behind their (i) button, so they do not cover the map on a phone.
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
      overlays.current?.destroy()
      overlays.current = null
      m.remove()
      map.current = null
    }
    // The map is created once; `focus` only sets where it first opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The planning layers and the site pins follow their switches.
  useEffect(() => {
    if (loaded) overlays.current?.set(layers)
  }, [loaded, layers])

  useEffect(() => {
    const m = map.current
    if (!m || !loaded) return
    ;(m.getSource('sites') as maplibregl.GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: showSites
        ? sites.map((site) => ({
            type: 'Feature' as const,
            properties: {
              id: site.id,
              name: site.name,
              facts: [site.totalScore != null && `Score ${site.totalScore}/100`, `${site.votes} ${site.votes === 1 ? 'vote' : 'votes'}`, site.highlight === 'chosen' && 'chosen', site.highlight === 'backup' && 'backup'].filter(Boolean).join(' · '),
              color: pinColor(site),
              radius: 7 + Math.min(site.votes, 6) * 1.5,
              ring: site.highlight === 'backup' ? '#f2b01e' : '#fdfdfb',
              ringWidth: site.highlight ? 3 : 2,
            },
            geometry: { type: 'Point' as const, coordinates: [site.lon, site.lat] },
          }))
        : [],
    })
  }, [loaded, sites, showSites])

  const toggleLayer = (id: string) =>
    setLayers((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]
      localStorage.setItem(LAYERS_KEY, JSON.stringify(next))
      return next
    })

  useFillBelow(anchor)

  function fit(box: Bbox, animate = true) {
    const m = map.current
    if (!m) return
    follow.current = false
    m.fitBounds(
      [
        [box[0], box[1]],
        [box[2], box[3]],
      ],
      { padding: { top: 70, bottom: 70, left: 40, right: 60 }, maxZoom: 15, animate },
    )
  }

  // Tracks and waypoints follow the list.
  useEffect(() => {
    const m = map.current
    if (!m || !loaded) return
    const shown = tracks.filter((t) => !hidden.includes(t.key))
    ;(m.getSource('tracks') as maplibregl.GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: shown.map((t) => ({
        type: 'Feature',
        properties: { key: t.key, color: t.color, label: t.label },
        geometry: { type: 'MultiLineString', coordinates: t.track.lines.map((l) => l.map(([lon, lat]) => [lon, lat])) },
      })),
    })
    ;(m.getSource('track-tags') as maplibregl.GeoJSONSource).setData({ type: 'FeatureCollection', features: trackTagFeatures(files.filter((f) => f.data.tracks.some((_, i) => !hidden.includes(`${f.id}:${i}`)))) })
    ;(m.getSource('waypoints') as maplibregl.GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: showWaypoints
        ? files.flatMap((f) =>
            f.data.waypoints.map((w) => ({
              type: 'Feature' as const,
              properties: { name: w.name, note: w.note ?? '', ele: w.ele != null ? `${Math.round(w.ele * 3.28084).toLocaleString()} ft` : '' },
              geometry: { type: 'Point' as const, coordinates: [w.lon, w.lat] },
            })),
          )
        : [],
    })
    // Open on the trip's tracks the first time there are any.
    if (!fitted.current && allBbox) {
      fitted.current = true
      fit(allBbox, false)
    }
     
  }, [loaded, tracks, files, hidden, showWaypoints, allBbox])

  // --- Location: only while this page is on screen (see src/lib/gps.ts) -------------------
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
    if (!locating) return gps.current?.start()
    const fix = gpsState.fix
    if (fix) map.current?.easeTo({ center: [fix.lon, fix.lat], zoom: Math.max(map.current.getZoom(), 14), duration: 600 })
  }

  // --- Opening and sharing GPX files -----------------------------------------------------
  async function readFile(e: ChangeEvent<HTMLInputElement>, forEveryone: boolean) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    setFileNote(null)
    try {
      const name = trackFileTitle(file.name) || 'Tracks'
      const data = await readTrackFile(file)
      if (forEveryone) {
        // Not shared yet: first it needs its year and place (see the form in the Tracks panel).
        setPending({ name, data })
      } else {
        const what = `${data.tracks.length} ${data.tracks.length === 1 ? 'track' : 'tracks'} and ${data.waypoints.length} ${data.waypoints.length === 1 ? 'waypoint' : 'waypoints'}`
        const saved = await saveLocalFile(name, data)
        setLocalFiles((cur) => [...cur, saved])
        setFileNote({ ok: true, text: `Added ${name}: ${what}. It is kept on this device only.` })
      }
      const box = gpxBbox(data)
      if (box) fit(box)
    } catch (err) {
      setFileNote({ ok: false, text: err instanceof Error && err.message ? err.message : 'That file could not be read.' })
    } finally {
      setBusy(false)
    }
  }

  async function sharePending(label: TrackLabel) {
    if (!pending) return
    setBusy(true)
    setFileNote(null)
    try {
      const result = await share(pending.name, pending.data, label)
      if (!result.ok) throw new Error(result.error)
      const n = pending.data.tracks.length
      setFileNote({ ok: true, text: `Shared ${pending.name} with everyone as ${trackLabel(label)}: ${n} ${n === 1 ? 'track' : 'tracks'}.` })
      setPending(null)
    } catch (err) {
      setFileNote({ ok: false, text: err instanceof Error && err.message ? err.message : 'That file could not be shared.' })
    } finally {
      setBusy(false)
    }
  }

  async function saveLabel(file: MapFile, label: TrackLabel) {
    setBusy(true)
    setFileNote(null)
    const result = await relabel(file.id, label)
    setBusy(false)
    if (!result.ok) return setFileNote({ ok: false, text: result.error })
    setEditing(null)
  }

  async function removeFile(file: MapFile) {
    setFileNote(null)
    if (file.local) {
      await removeLocalFile(file.id)
      setLocalFiles((cur) => cur.filter((f) => f.id !== file.id))
    } else {
      const result = await unshare(file.id)
      if (!result.ok) setFileNote({ ok: false, text: result.error })
    }
  }

  const toggleTrack = (key: string) =>
    setHidden((cur) => {
      const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(next))
      return next
    })

  // The area to save for the trail: this year's tracks when there are any, otherwise every track on the map.
  const thisYear = useMemo(() => (tripYear ? unionBbox(files.filter((f) => f.year === tripYear).map((f) => gpxBbox(f.data))) : null), [files, tripYear])
  const tripBox = useMemo(() => (thisYear ? padBbox(thisYear, BUFFER_MILES) : allBbox ? padBbox(allBbox, BUFFER_MILES) : null), [thisYear, allBbox])
  const tracksLabel = thisYear ? `Chuckfest ${tripYear}'s tracks, with room around them` : 'Every track on the map, with room around them'
  const tripAreaBox = tripArea?.current?.bbox
  useEffect(() => {
    const m = map.current
    if (!m || !loaded) return
    const [w, s, e, n] = tripAreaBox ?? [0, 0, 0, 0]
    ;(m.getSource('trip-area') as maplibregl.GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: tripAreaBox ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[w, s], [e, s], [e, n], [w, n], [w, s]] } }] : [],
    })
  }, [loaded, tripAreaBox])

  return (
    <div ref={anchor}>
    <div className={FILL_CLASSES}>
      <div ref={el} className="h-full w-full bg-[#f1efe4]" role="application" aria-label={`Planning map for ${tripLabel}`} />

      {!online && (
        <p className="pointer-events-none absolute left-3 top-[9.75rem] z-10 flex items-center gap-1.5 whitespace-nowrap rounded-full bg-night px-3 py-1.5 text-xs font-semibold text-card shadow">
          <WifiOff size={14} aria-hidden /> No signal: showing saved areas
        </p>
      )}

      <div className="absolute left-3 top-3 z-10 flex flex-col gap-2">
        <button type="button" onClick={() => setPanel(panel === 'layers' ? null : 'layers')} aria-expanded={panel === 'layers'} className={mapButton}>
          <Layers size={17} aria-hidden /> Layers{layers.length ? ` (${layers.length})` : ''}
        </button>
        <button type="button" onClick={() => setPanel(panel === 'tracks' ? null : 'tracks')} aria-expanded={panel === 'tracks'} className={mapButton}>
          <Route size={17} aria-hidden /> Tracks{tracks.length ? ` (${tracks.length})` : ''}
        </button>
        <button type="button" onClick={() => setPanel(panel === 'offline' ? null : 'offline')} aria-expanded={panel === 'offline'} className={mapButton}>
          <CloudDownload size={17} aria-hidden /> Offline
        </button>
      </div>

      <div className="absolute bottom-10 right-3 z-10 flex flex-col items-end gap-2">
        {gpsState.message && <p className="max-w-[15rem] rounded-lg bg-card px-3 py-2 text-xs text-ink shadow">{gpsState.message}</p>}
        {locating && (
          <button type="button" onClick={() => gps.current?.stop()} className={cn(mapButton, 'text-xs')}>
            Turn location off
          </button>
        )}
        <button
          type="button"
          onClick={centerOnMe}
          aria-label={locating ? 'Center on my location' : 'Show my location'}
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

      {panel && (
        <section
          aria-label={PANEL_TITLES[panel]}
          className="absolute inset-x-0 bottom-0 z-20 max-h-[72%] overflow-y-auto rounded-t-2xl border-t border-line bg-card p-4 shadow-[0_-6px_24px_rgba(20,35,27,0.18)] sm:inset-x-auto sm:bottom-auto sm:left-[9.5rem] sm:top-3 sm:max-h-[calc(100%-1.5rem)] sm:w-[23rem] sm:rounded-xl sm:border sm:shadow-lg"
        >
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-lg font-semibold">{PANEL_TITLES[panel]}</h2>
            <button type="button" onClick={() => setPanel(null)} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-paper">
              <X size={20} />
            </button>
          </div>

          {panel === 'layers' ? (
            <div>
              <label className="flex cursor-pointer items-start gap-2.5 py-1.5">
                <input
                  type="checkbox"
                  className="mt-0.5 h-5 w-5 shrink-0 accent-pine"
                  checked={showSites}
                  onChange={(e) => {
                    localStorage.setItem(SITES_KEY, e.target.checked ? 'on' : 'off')
                    setShowSites(e.target.checked)
                  }}
                />
                <span>
                  <span className="block text-sm font-semibold text-ink">Candidate sites ({sites.length})</span>
                  <span className="block text-xs text-muted">
                    <span className="font-semibold text-pine">Green</span> scores 75 or more, <span className="font-semibold text-lake">blue</span> 68 to 74,{' '}
                    <span className="font-semibold text-[#9a6b00]">gold</span> the chosen site. Bigger pins have more votes.
                  </span>
                </span>
              </label>
              {LAYER_GROUPS.map((group) => (
                <fieldset key={group} className="mt-2 border-t border-line pt-2">
                  <legend className="float-left mb-1 w-full text-xs font-semibold text-muted">{group}</legend>
                  {MAP_LAYERS.filter((l) => l.group === group).map((l) => {
                    const color = swatch(l)
                    return (
                      <label key={l.id} className="flex cursor-pointer items-start gap-2.5 py-1.5 clear-both">
                        <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-pine" checked={layers.includes(l.id)} onChange={() => toggleLayer(l.id)} />
                        <span>
                          <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                            {color && <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-sm border-2" style={{ borderColor: color.outline, backgroundColor: `color-mix(in srgb, ${color.fill} 40%, transparent)` }} />}
                            {l.label}
                          </span>
                          <span className="block text-xs text-muted">{l.hint}</span>
                          {layers.includes(l.id) && layerNotes[l.id] && <span className="block text-xs font-semibold text-ink">{layerNotes[l.id]}</span>}
                        </span>
                      </label>
                    )
                  })}
                </fieldset>
              ))}
              <p className="mt-2 border-t border-line pt-2 text-xs text-muted">These layers are read live from the agencies that publish them, so they need a connection. Select a fire or park on the map for its name.</p>
            </div>
          ) : panel === 'tracks' ? (
            <div className="space-y-4">
              {!files.length && <p className="text-sm text-muted">No tracks yet. {canShare ? 'Share a track file with everyone, or open one just for yourself.' : 'An admin can share a track file; you can also open one of your own.'}</p>}
              {files.map((file) => (
                <div key={file.id}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      {!file.local &&
                        (trackLabel(file) ? (
                          <p className="truncate text-[15px] font-semibold text-bark">{trackLabel(file)}</p>
                        ) : (
                          <p className="text-sm font-semibold text-ember">Year and place not set</p>
                        ))}
                      <p className="truncate text-sm font-semibold">
                        {file.name}
                        <span className="font-normal text-muted"> · {file.local ? 'on this device only' : 'shared with everyone'}</span>
                      </p>
                      {!file.local && canShare && editing !== file.id && (
                        <button type="button" onClick={() => setEditing(file.id)} className="text-xs font-semibold text-lake underline">
                          {trackLabel(file) ? 'Change year or place' : 'Add the year and place'}
                        </button>
                      )}
                    </div>
                    {(file.local || canShare) && (
                      <button type="button" onClick={() => removeFile(file)} aria-label={`Remove ${file.name}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-paper hover:text-ember">
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                  {editing === file.id && (
                    <div className="mt-2">
                      <TrackLabelForm years={years} initial={file} title={`Which Chuckfest is ${file.name} from?`} saveLabel="Save" busy={busy} onSave={(label) => saveLabel(file, label)} onCancel={() => setEditing(null)} />
                    </div>
                  )}
                  <ul className="mt-1 space-y-1">
                    {tracks
                      .filter((t) => t.fileId === file.id)
                      .map((t) => {
                        const score = trackDifficulty(t.track.stats)
                        const box = bboxOf(t.track.lines.flat())
                        return (
                          <li key={t.key} className="flex items-start gap-2.5 rounded-lg px-1 py-1.5">
                            <input type="checkbox" checked={!hidden.includes(t.key)} onChange={() => toggleTrack(t.key)} aria-label={`Show ${t.track.name}`} className="mt-1 h-5 w-5 accent-pine" />
                            <button type="button" onClick={() => box && fit(box)} className="min-w-0 flex-1 text-left">
                              <span className="flex items-center gap-2">
                                <span aria-hidden className="h-1.5 w-6 shrink-0 rounded-full" style={{ backgroundColor: t.color }} />
                                <span className="truncate text-[15px] font-semibold text-ink">{t.track.name}</span>
                              </span>
                              <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                                {statsLine(t.track.stats)}
                                {score && <DifficultyBadge value={score} />}
                              </span>
                            </button>
                          </li>
                        )
                      })}
                    {file.data.waypoints.length > 0 && <li className="px-1 text-sm text-muted">{file.data.waypoints.length} {file.data.waypoints.length === 1 ? 'waypoint' : 'waypoints'}</li>}
                  </ul>
                </div>
              ))}
              {files.some((f) => f.data.waypoints.length > 0) && (
                <label className="flex items-center gap-2.5 text-sm">
                  <input type="checkbox" checked={showWaypoints} onChange={(e) => setShowWaypoints(e.target.checked)} className="h-5 w-5 accent-pine" />
                  Show waypoints
                </label>
              )}
              {tracks.length > 0 && <p className="text-xs text-muted">Select a track to zoom to it. Difficulty is the Shenandoah score, adjusted for the track&apos;s highest point.</p>}
              {pending ? (
                <div className="border-t border-line pt-3">
                  <TrackLabelForm
                    years={years}
                    initial={{ year: null, location: null }}
                    title={`Which Chuckfest is ${pending.name} from?`}
                    saveLabel="Share with everyone"
                    busy={busy}
                    onSave={sharePending}
                    onCancel={() => setPending(null)}
                  />
                </div>
              ) : (
                <div className="border-t border-line pt-3">
                  <div className="flex flex-wrap gap-2">
                    <label className={cn(buttonish, busy && 'pointer-events-none opacity-50')}>
                      Open a track file
                      <input type="file" accept={TRACK_FILE_ACCEPT} className="sr-only" onChange={(e) => readFile(e, false)} />
                    </label>
                    {canShare && (
                      <label className={cn(buttonish, 'border-pine bg-pine text-card', busy && 'pointer-events-none opacity-50')}>
                        Share a track file with everyone
                        <input type="file" accept={TRACK_FILE_ACCEPT} className="sr-only" onChange={(e) => readFile(e, true)} />
                      </label>
                    )}
                  </div>
                  <p className="mt-2 text-xs text-muted">{TRACK_FILE_KINDS}, from any app or watch: Garmin, AllTrails, Gaia GPS, CalTopo, Strava, Google Earth.</p>
                </div>
              )}
              {fileNote && (
                <p role={fileNote.ok ? 'status' : 'alert'} className={cn('text-sm', fileNote.ok ? 'text-pine' : 'text-ember')}>
                  {fileNote.text}
                </p>
              )}
            </div>
          ) : (
            <OfflinePanel tripArea={tripArea} tripBox={tripBox} tracksLabel={tracksLabel} tripLabel={tripLabel} viewBox={() => {
              const b = map.current?.getBounds()
              return b ? ([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] as Bbox) : null
            }} onShow={fit} online={online} />
          )}
        </section>
      )}
    </div>
    </div>
  )
}

const PANEL_TITLES = { layers: 'Map layers', tracks: 'Tracks', offline: 'Offline maps' } as const

const mapButton = 'inline-flex h-10 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-sm font-semibold text-ink shadow-sm'
const buttonish = 'inline-flex h-10 cursor-pointer items-center rounded-lg border border-line bg-card px-3 text-sm font-semibold text-ink focus-within:outline focus-within:outline-2 focus-within:outline-lake'

function OfflinePanel({
  tripArea,
  tripBox,
  tracksLabel,
  tripLabel,
  viewBox,
  onShow,
  online,
}: {
  tripArea: TripAreaTools | null
  tripBox: Bbox | null
  /** What `tripBox` covers, in words. */
  tracksLabel: string
  tripLabel: string
  viewBox: () => Bbox | null
  onShow: (box: Bbox) => void
  online: boolean
}) {
  const [regions, setRegions] = useState<SavedRegion[]>(listRegions)
  const [area, setArea] = useState<'trip' | 'view'>(tripBox ? 'trip' : 'view')
  const [name, setName] = useState('')
  const [progress, setProgress] = useState<Progress | null>(null)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [pageSaved, setPageSaved] = useState<boolean | null>(null)
  const [storage, setStorage] = useState<string | null>(null)
  const [view, setView] = useState<Bbox | null>(viewBox)
  const abort = useRef<AbortController | null>(null)
  const supported = offlineSupported()

  /** Things only the browser can answer, and only after a moment: is the page saved, and how much room is used. */
  const check = useCallback(() => {
    shellSaved().then(setPageSaved).catch(() => setPageSaved(false))
    navigator.storage
      ?.estimate?.()
      .then((e) => setStorage(e.usage != null && e.quota != null ? `${formatBytes(e.usage)} used of about ${formatBytes(e.quota)} this browser allows.` : null))
      .catch(() => {})
  }, [])
  const refresh = () => {
    setRegions(listRegions())
    check()
  }
  useEffect(check, [check])

  const box = area === 'trip' ? tripBox : view
  const plan = useMemo(() => (box ? planDownload(box) : null), [box])
  const problem = plan ? planProblem(plan) : null
  const size = box ? bboxSizeMiles(box) : null
  const defaultName = area === 'trip' ? `${tripLabel} tracks` : `Map area, ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`

  async function start() {
    if (!box || !plan) return
    setNote(null)
    abort.current = new AbortController()
    setProgress({ done: 0, total: planCount(plan), bytes: 0 })
    try {
      const region = await downloadRegion(name || defaultName, box, plan, setProgress, abort.current.signal)
      const ready = await saveShell()
      setName('')
      setNote({
        ok: true,
        text: ready
          ? `Saved ${region.name} (${formatBytes(region.bytes)}). The map now opens with no signal. Try it: turn on airplane mode and reopen this page.`
          : `Saved ${region.name} (${formatBytes(region.bytes)}). One more step: reload this page once while you still have signal, so the map page itself is saved too.`,
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : ''
      setNote(message === 'cancelled' ? { ok: true, text: 'Download stopped. Nothing was saved.' } : { ok: false, text: message && message !== 'failed' ? message : 'The download did not finish. Check your connection and try again.' })
    } finally {
      setProgress(null)
      abort.current = null
      refresh()
    }
  }

  if (!supported) {
    return <p className="text-sm text-muted">This browser cannot save maps for offline use. On an iPhone, open Chuckfest in Safari; on Android, in Chrome.</p>
  }

  return (
    <div className="space-y-4">
      {tripArea && <TripAreaAdmin tools={tripArea} tracksBox={tripBox} tracksLabel={tracksLabel} viewBox={viewBox} tripLabel={tripLabel} onShow={onShow} />}
      <p className="text-sm text-muted">Save a map area on this phone before you lose signal. The trip&apos;s tracks are saved with it, and your location works without signal. The fire, snow and boundary layers need a connection.</p>

      {regions.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold">Saved on this device</h3>
          <ul className="mt-1 divide-y divide-line rounded-lg border border-line">
            {regions.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <button type="button" onClick={() => onShow(r.bbox)} className="min-w-0 text-left">
                  <span className="block truncate text-[15px] font-semibold text-ink">{r.name}</span>
                  <span className="block text-xs text-muted">
                    {formatBytes(r.bytes)} · saved {new Date(r.savedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteRegion(r.id)
                    setNote({ ok: true, text: `Deleted ${r.name} and freed ${formatBytes(r.bytes)}.` })
                    refresh()
                  }}
                  aria-label={`Delete ${r.name}`}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-paper hover:text-ember"
                >
                  <Trash2 size={17} />
                </button>
              </li>
            ))}
          </ul>
          {pageSaved === false && online && (
            <p className="mt-2 rounded-lg bg-gold-soft px-3 py-2 text-sm text-bark">
              The map page itself is not saved yet.{' '}
              <button type="button" className="font-semibold underline" onClick={() => saveShell().then((ok) => (ok ? refresh() : location.reload()))}>
                Finish saving
              </button>
            </p>
          )}
          {storage && <p className="mt-1 text-xs text-muted">{storage}</p>}
        </div>
      )}

      {progress ? (
        <div>
          <p className="text-sm font-semibold">
            Downloading: {progress.done.toLocaleString()} of {progress.total.toLocaleString()} pieces, {formatBytes(progress.bytes)}
          </p>
          <progress value={progress.done} max={progress.total} className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full accent-pine" />
          <p className="mt-1 text-xs text-muted">Keep this page open until it finishes.</p>
          <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={() => abort.current?.abort()}>
            Cancel
          </Button>
        </div>
      ) : (
        <div className="space-y-3 border-t border-line pt-3">
          <h3 className="text-sm font-semibold">Save an area</h3>
          <fieldset className="space-y-2">
            <legend className="sr-only">Which area</legend>
            <label className={cn('flex items-start gap-2.5 text-sm', !tripBox && 'opacity-50')}>
              <input type="radio" name="area" checked={area === 'trip'} disabled={!tripBox} onChange={() => setArea('trip')} className="mt-0.5 h-5 w-5 shrink-0 accent-pine" />
              <span>
                <span className="font-semibold text-ink">Around the trip&apos;s tracks</span>
                <span className="block text-muted">{tripBox ? `${tracksLabel} (${BUFFER_MILES} miles on each side).` : 'Available once there are tracks on the map.'}</span>
              </span>
            </label>
            <label className="flex items-start gap-2.5 text-sm">
              <input
                type="radio"
                name="area"
                checked={area === 'view'}
                onChange={() => {
                  setView(viewBox())
                  setArea('view')
                }}
                className="mt-0.5 h-5 w-5 shrink-0 accent-pine"
              />
              <span>
                <span className="font-semibold text-ink">What is on screen now</span>
                <span className="block text-muted">Move and zoom the map first, then choose this.</span>
              </span>
            </label>
          </fieldset>
          {plan && size && (
            <p className="rounded-lg bg-paper px-3 py-2 text-sm">
              <span className="font-semibold">About {formatBytes(plan.estimatedBytes)}</span>
              <span className="text-muted">
                {' '}
                · {Math.round(size.width)} by {Math.round(size.height)} miles · {planCount(plan).toLocaleString()} pieces, every zoom level
              </span>
            </p>
          )}
          {problem && (
            <p role="alert" className="text-sm text-ember">
              {problem}
            </p>
          )}
          <label className="block text-sm">
            <span className="mb-1 block font-semibold">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={defaultName} maxLength={60} className={inputClass} />
          </label>
          <Button type="button" onClick={start} disabled={!plan || !!problem || !online}>
            Save for offline
          </Button>
          {!online && <p className="text-sm text-muted">You need a connection to save an area.</p>}
        </div>
      )}

      {note && (
        <p role={note.ok ? 'status' : 'alert'} className={cn('text-sm', note.ok ? 'text-pine' : 'text-ember')}>
          {note.text}
        </p>
      )}
      <p className="border-t border-line pt-3 text-xs text-muted">
        On an iPhone, add Chuckfest to your Home Screen (Share, then Add to Home Screen) and open it from there. Otherwise iOS can clear saved maps after a week
        without use. Carry a second map app as a backup.
      </p>
    </div>
  )
}
