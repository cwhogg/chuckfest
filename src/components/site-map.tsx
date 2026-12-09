'use client'

import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { BASEMAP } from '@/lib/map-layers'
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

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function pinColor(site: MapSite) {
  if (site.highlight === 'chosen') return '#f2b01e'
  const s = site.totalScore ?? 0
  return s >= 75 ? '#1f5135' : s >= 68 ? '#24678a' : '#647068'
}

/**
 * Where the sites are: pins on a topographic map, and nothing else. The fire, snow and
 * boundary layers live on the admins' planning map (Admin, then Map).
 */
export function SiteMap({
  sites,
  className,
  focus,
  legend = false,
}: {
  sites: MapSite[]
  className?: string
  focus?: { latitude: number; longitude: number; zoom?: number }
  /** Explain the pin colors and sizes; for a map of many sites. */
  legend?: boolean
}) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const markers = useRef<L.LayerGroup | null>(null)
  // The map may be created while hidden (the phone list view); it is fitted once it has a size.
  const fit = useRef<() => void>(() => {})
  const needsFit = useRef(true)

  // Create the map once.
  useEffect(() => {
    if (!el.current || map.current) return
    const m = L.map(el.current, { zoomControl: true, attributionControl: true }).setView([37.6, -119.2], 7)
    L.tileLayer(BASEMAP.url, { attribution: BASEMAP.attribution, maxZoom: BASEMAP.maxZoom }).addTo(m)
    markers.current = L.layerGroup().addTo(m)
    map.current = m
    const ro = new ResizeObserver(() => {
      m.invalidateSize()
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
  useEffect(() => {
    const m = map.current
    const group = markers.current
    if (!m || !group) return
    group.clearLayers()
    for (const s of sites) {
      const radius = 7 + Math.min(s.votes, 6) * 1.5
      L.circleMarker([s.latitude, s.longitude], {
        radius,
        color: s.highlight === 'backup' ? '#f2b01e' : '#fdfdfb',
        weight: s.highlight ? 3 : 2,
        fillColor: pinColor(s),
        fillOpacity: 0.95,
      })
        .bindPopup(
          `<div style="font-family:inherit;min-width:160px"><b style="font-size:14px">${esc(s.name)}</b><br>` +
            `${s.totalScore != null ? `Score ${s.totalScore}/100 · ` : ''}${s.votes} vote${s.votes === 1 ? '' : 's'}<br>` +
            `<a href="/sites/${s.id}" style="color:#24678a;font-weight:600">View site</a></div>`,
        )
        .addTo(group)
    }
    fit.current = () => {
      const size = m.getSize()
      if (!size.x || !size.y) return // hidden: try again when it is shown
      if (focus) m.setView([focus.latitude, focus.longitude], focus.zoom ?? 11)
      else if (sites.length > 1) m.fitBounds(L.latLngBounds(sites.map((s) => [s.latitude, s.longitude])), { padding: [30, 30], maxZoom: 9 })
      needsFit.current = false
    }
    needsFit.current = true
    fit.current()
  }, [sites, focus])

  return (
    <div className={cn('relative isolate overflow-hidden rounded-xl border border-line', className)}>
      <div ref={el} className="h-full w-full" />
      {legend && (
        <p className="pointer-events-none absolute bottom-6 left-3 z-[500] max-w-[15rem] rounded-lg border border-line bg-card/95 px-3 py-2 text-xs text-muted shadow-sm">
          <span className="font-semibold text-pine">Green</span> pins score 75 or more, <span className="font-semibold text-lake">blue</span> 68 to 74. Bigger pins have more votes.
        </p>
      )}
    </div>
  )
}
