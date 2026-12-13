'use client'

import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { BASEMAP } from '@/lib/map-layers'
import { addMapIcons } from './trail-map/icons'
import { MAP_ATTRIBUTION, setUpMapLoading } from './trail-map/protocol'
import { trailMapStyle } from './trail-map/style'
import { cn } from './ui'

export type MapSite = {
  id: string
  name: string
  latitude: number
  longitude: number
  totalScore: number | null
  votes: number
  highlight?: 'chosen' | 'backup' | 'mine'
}

/** What is drawn under the pins. "map" is the app's own hiking map; the other two come from the USGS. */
type Base = 'map' | 'topo' | 'satellite'
const BASES: [Base, string][] = [
  ['map', 'Map'],
  ['topo', 'Topo'],
  ['satellite', 'Satellite'],
]
const BASE_KEY = 'cf.sites-map.base'
const SATELLITE_URL = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'
/** Satellite pictures go under the map's own lettering, so lakes, peaks and towns keep their names. */
const FIRST_LABEL = 'contour-label'

function pinColor(site: MapSite) {
  if (site.highlight === 'chosen') return '#f2b01e'
  const s = site.totalScore ?? 0
  return s >= 75 ? '#1f5135' : s >= 68 ? '#24678a' : '#647068'
}

const votesText = (n: number) => `${n} vote${n === 1 ? '' : 's'}`

/** The name and numbers for a site, as shown beside its pin. Built as elements, never as HTML text. */
function label(site: MapSite, withLink: boolean) {
  const box = document.createElement('div')
  box.className = 'cf-site-label'
  const name = document.createElement('strong')
  name.textContent = site.name
  const meta = document.createElement('span')
  meta.textContent = `${site.totalScore != null ? `${site.totalScore}/100 · ` : ''}${votesText(site.votes)}`
  box.append(name, meta)
  if (withLink) {
    const link = document.createElement('a')
    link.href = `/sites/${site.id}`
    link.textContent = 'View site'
    box.append(link)
  }
  return box
}

/**
 * Where the sites are: pins on a clean hiking map, and nothing else. Pointing at a pin names the
 * site; pressing it gives a link to the site. `activeId` lights up one pin from outside (a card
 * in the list), and `onHover` reports the pin being pointed at. The fire, snow and boundary
 * layers live on the admins' planning map (Admin, then Map).
 */
export function SiteMap({
  sites,
  className,
  focus,
  legend = false,
  activeId = null,
  onHover,
}: {
  sites: MapSite[]
  className?: string
  focus?: { latitude: number; longitude: number; zoom?: number }
  /** Explain the pin colors and sizes; for a map of many sites. */
  legend?: boolean
  activeId?: string | null
  onHover?: (id: string | null) => void
}) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const tip = useRef<maplibregl.Popup | null>(null)
  const card = useRef<maplibregl.Popup | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [hovered, setHovered] = useState<string | null>(null)
  const [base, setBase] = useState<Base>(() => {
    try {
      const saved = localStorage.getItem(BASE_KEY)
      return BASES.some(([b]) => b === saved) ? (saved as Base) : 'map'
    } catch {
      return 'map'
    }
  })
  // The handlers below are attached once; these keep them pointed at the latest props.
  const latest = useRef({ sites, onHover })
  useEffect(() => {
    latest.current = { sites, onHover }
  })
  // The map may be created while hidden (the phone list view); it is fitted once it has a size.
  const fit = useRef<() => void>(() => {})
  const needsFit = useRef(true)

  // Create the map once.
  useEffect(() => {
    if (!el.current || map.current) return
    const m = new maplibregl.Map({
      container: el.current,
      style: trailMapStyle({ ...setUpMapLoading(), attribution: MAP_ATTRIBUTION }),
      center: [-119.2, 37.6],
      zoom: 6,
      minZoom: 5,
      maxZoom: 15,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    })
    m.touchZoomRotate.disableRotation()
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    m.on('styleimagemissing', () => addMapIcons(m))
    tip.current = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 16, maxWidth: '240px', className: 'cf-site-tip' })
    card.current = new maplibregl.Popup({ offset: 16, maxWidth: '240px', className: 'cf-site-card' })

    m.on('load', () => {
      addMapIcons(m)
      // Seen from far out, the forest and park boundaries are a tangle: keep them faint until zoomed in.
      m.setPaintProperty('park-edge', 'line-opacity', ['interpolate', ['linear'], ['zoom'], 6, 0.16, 10, 0.55])
      m.addSource('satellite', { type: 'raster', tiles: [SATELLITE_URL], tileSize: 256, maxzoom: 16, attribution: 'Imagery: USGS The National Map' })
      m.addSource('topo', { type: 'raster', tiles: [BASEMAP.url], tileSize: 256, maxzoom: BASEMAP.maxZoom, attribution: BASEMAP.attribution })
      m.addLayer({ id: 'base-satellite', type: 'raster', source: 'satellite', layout: { visibility: 'none' } }, FIRST_LABEL)
      // The topographic sheet has its own lettering, so it covers the whole map.
      m.addLayer({ id: 'base-topo', type: 'raster', source: 'topo', layout: { visibility: 'none' } })

      m.addSource('sites', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      const none: maplibregl.FilterSpecification = ['==', ['get', 'id'], '']
      m.addLayer({ id: 'site-glow', type: 'circle', source: 'sites', filter: none, paint: { 'circle-radius': ['+', ['get', 'radius'], 11], 'circle-color': '#f2b01e', 'circle-opacity': 0.4 } })
      m.addLayer({
        id: 'site-pin',
        type: 'circle',
        source: 'sites',
        layout: { 'circle-sort-key': ['get', 'votes'] },
        paint: {
          'circle-radius': ['get', 'radius'],
          'circle-color': ['get', 'color'],
          'circle-opacity': 0.95,
          'circle-stroke-color': ['get', 'stroke'],
          'circle-stroke-width': ['get', 'strokeWidth'],
        },
      })
      m.addLayer({
        id: 'site-active',
        type: 'circle',
        source: 'sites',
        filter: none,
        paint: { 'circle-radius': ['+', ['get', 'radius'], 3], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#14231b', 'circle-stroke-width': 3 },
      })

      const idAt = (e: maplibregl.MapLayerMouseEvent) => String(e.features?.[0]?.properties?.id ?? '') || null
      let pointing: string | null = null
      const point = (id: string | null) => {
        if (id === pointing) return
        pointing = id
        m.getCanvas().style.cursor = id ? 'pointer' : ''
        setHovered(id)
        latest.current.onHover?.(id)
      }
      m.on('mousemove', 'site-pin', (e) => point(idAt(e)))
      m.on('mouseleave', 'site-pin', () => point(null))
      m.on('click', 'site-pin', (e) => {
        const site = latest.current.sites.find((s) => s.id === idAt(e))
        if (!site) return
        tip.current?.remove()
        card.current?.setLngLat([site.longitude, site.latitude]).setDOMContent(label(site, true)).addTo(m)
      })

      const credits = el.current?.querySelector('.maplibregl-ctrl-attrib')
      credits?.classList.remove('maplibregl-compact-show')
      credits?.removeAttribute('open')
      setLoaded(true)
    })
    map.current = m
    const ro = new ResizeObserver(() => {
      m.resize()
      if (needsFit.current) fit.current()
    })
    ro.observe(el.current)
    return () => {
      ro.disconnect()
      m.remove()
      map.current = null
    }
  }, [])

  // Site pins.
  const focusLat = focus?.latitude
  const focusLon = focus?.longitude
  const focusZoom = focus?.zoom
  useEffect(() => {
    const m = map.current
    if (!m || !loaded) return
    ;(m.getSource('sites') as maplibregl.GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: sites.map((s) => ({
        type: 'Feature',
        properties: {
          id: s.id,
          votes: s.votes,
          radius: 7 + Math.min(s.votes, 6) * 1.5,
          color: pinColor(s),
          stroke: s.highlight === 'backup' ? '#f2b01e' : '#fdfdfb',
          strokeWidth: s.highlight ? 3 : 2,
        },
        geometry: { type: 'Point', coordinates: [s.longitude, s.latitude] },
      })),
    })
    card.current?.remove()
    fit.current = () => {
      const box = m.getContainer()
      if (!box.clientWidth || !box.clientHeight) return // hidden: try again when it is shown
      // This map's zoom numbers run one lower than the old map's for the same view.
      if (focusLat != null && focusLon != null) m.jumpTo({ center: [focusLon, focusLat], zoom: (focusZoom ?? 11) - 1 })
      else if (sites.length > 1) {
        const bounds = new maplibregl.LngLatBounds()
        for (const s of sites) bounds.extend([s.longitude, s.latitude])
        m.fitBounds(bounds, { padding: 36, maxZoom: 8, animate: false })
      } else if (sites.length === 1) m.jumpTo({ center: [sites[0].longitude, sites[0].latitude], zoom: 9 })
      needsFit.current = false
    }
    needsFit.current = true
    fit.current()
  }, [loaded, sites, focusLat, focusLon, focusZoom])

  // The pin being pointed at, on the map or from a card in the list: ringed, glowing and named.
  const active = activeId ?? hovered
  useEffect(() => {
    const m = map.current
    if (!m || !loaded) return
    const only: maplibregl.FilterSpecification = ['==', ['get', 'id'], active ?? '']
    m.setFilter('site-glow', only)
    m.setFilter('site-active', only)
    const site = active ? sites.find((s) => s.id === active) : undefined
    if (site && !card.current?.isOpen()) tip.current?.setLngLat([site.longitude, site.latitude]).setDOMContent(label(site, false)).addTo(m)
    else tip.current?.remove()
  }, [loaded, active, sites])

  // The chosen base map.
  useEffect(() => {
    const m = map.current
    if (!m || !loaded) return
    m.setLayoutProperty('base-satellite', 'visibility', base === 'satellite' ? 'visible' : 'none')
    m.setLayoutProperty('base-topo', 'visibility', base === 'topo' ? 'visible' : 'none')
  }, [loaded, base])

  const choose = (next: Base) => {
    setBase(next)
    try {
      localStorage.setItem(BASE_KEY, next)
    } catch {
      // Private browsing: the choice lasts for this visit only.
    }
  }

  return (
    <div className={cn('relative isolate overflow-hidden rounded-xl border border-line', className)}>
      <div ref={el} className="h-full w-full bg-[#f1efe4]" role="application" aria-label="Map of the sites" />
      <div role="group" aria-label="Map style" className="absolute left-3 top-3 z-10 flex rounded-lg border border-line bg-card/95 p-0.5 shadow-sm">
        {BASES.map(([value, name]) => (
          <button
            key={value}
            type="button"
            aria-pressed={base === value}
            onClick={() => choose(value)}
            className={cn('h-8 rounded-md px-2.5 text-xs font-semibold', base === value ? 'bg-pine-soft text-pine' : 'text-muted hover:text-ink')}
          >
            {name}
          </button>
        ))}
      </div>
      {legend && (
        <p className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[15rem] rounded-lg border border-line bg-card/95 px-3 py-2 text-xs text-muted shadow-sm">
          <span className="font-semibold text-pine">Green</span> pins score 75 or more, <span className="font-semibold text-lake">blue</span> 68 to 74. Bigger pins have more votes.
        </p>
      )}
    </div>
  )
}
