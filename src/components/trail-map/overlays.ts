import * as maplibregl from 'maplibre-gl'
import { MAP_LAYERS, SMOKE_COLORS, exportTileUrl, featureQueryUrl, type LayerDef } from '@/lib/map-layers'

/**
 * The planning layers on the admins' map: fires, smoke, snow and land boundaries, read live
 * from the agencies that publish them. Server-drawn layers arrive as picture tiles; shapes
 * (fire perimeters, parks) are fetched for the area on screen and drawn here, so they can be
 * selected for their name and size.
 */

const src = (id: string) => `overlay-${id}`
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export class Overlays {
  private active = new Set<string>()
  private loads = new Map<string, AbortController>()
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly map: maplibregl.Map,
    /** Overlays are inserted beneath this layer, so tracks and labels stay on top. */
    private readonly below: string,
    private readonly onNote: (id: string, note: string | null) => void,
  ) {
    map.on('moveend', this.refreshSoon)
  }

  destroy() {
    this.map.off('moveend', this.refreshSoon)
    if (this.timer) clearTimeout(this.timer)
    for (const load of this.loads.values()) load.abort()
  }

  /** Show exactly these layers. */
  set(ids: string[]) {
    const want = new Set(ids)
    for (const def of MAP_LAYERS) {
      const on = want.has(def.id)
      if (on && !this.map.getSource(src(def.id))) this.add(def)
      for (const layer of this.layerIds(def)) {
        if (this.map.getLayer(layer)) this.map.setLayoutProperty(layer, 'visibility', on ? 'visible' : 'none')
      }
      if (!on) this.onNote(def.id, null)
    }
    this.active = want
    this.refresh()
  }

  private layerIds(def: LayerDef) {
    return def.kind === 'dynamic' ? [src(def.id)] : [`${src(def.id)}-fill`, `${src(def.id)}-line`]
  }

  private add(def: LayerDef) {
    const id = src(def.id)
    if (def.kind === 'dynamic') {
      this.map.addSource(id, { type: 'raster', tiles: [exportTileUrl(def)], tileSize: 512, minzoom: def.minZoom ?? 0 })
      this.map.addLayer({ id, type: 'raster', source: id, minzoom: def.minZoom ?? 0, paint: { 'raster-opacity': def.opacity } }, this.below)
      return
    }
    this.map.addSource(id, { type: 'geojson', data: EMPTY })
    const smoke = def.kind === 'smoke'
    const fill = smoke ? (['match', ['get', 'density'], 'Heavy', SMOKE_COLORS.Heavy, 'Medium', SMOKE_COLORS.Medium, SMOKE_COLORS.Light] as maplibregl.ExpressionSpecification) : def.color
    this.map.addLayer({ id: `${id}-fill`, type: 'fill', source: id, paint: { 'fill-color': fill, 'fill-opacity': smoke ? 0.35 : (def.fillOpacity ?? 0.22) } }, this.below)
    this.map.addLayer(
      { id: `${id}-line`, type: 'line', source: id, paint: { 'line-color': smoke ? fill : (def.outline ?? def.color), 'line-width': smoke ? 0.5 : (def.weight ?? 1.5) } },
      this.below,
    )
    this.map.on('click', `${id}-fill`, (e) => {
      const feature = e.features?.[0]
      if (!feature) return
      const props = Object.fromEntries(Object.entries(feature.properties ?? {}).map(([k, v]) => [k, typeof v === 'string' ? esc(v) : v]))
      const html = def.kind === 'feature' ? def.popup(props) : `Smoke: ${esc(feature.properties?.density)}`
      new maplibregl.Popup({ maxWidth: '260px' }).setLngLat(e.lngLat).setHTML(html).addTo(this.map)
    })
    if (smoke) this.loadSmoke(def.id)
  }

  private refreshSoon = () => {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.refresh(), 350)
  }

  /** Fetch shapes for the area on screen, for each shape layer that is on. */
  private refresh() {
    const bounds = this.map.getBounds()
    const zoom = this.map.getZoom()
    // A little beyond the screen, so a small pan does not show a hard edge.
    const padX = (bounds.getEast() - bounds.getWest()) * 0.25
    const padY = (bounds.getNorth() - bounds.getSouth()) * 0.25
    const box: [number, number, number, number] = [bounds.getWest() - padX, bounds.getSouth() - padY, bounds.getEast() + padX, bounds.getNorth() + padY]
    for (const def of MAP_LAYERS) {
      if (def.kind !== 'feature' || !this.active.has(def.id)) continue
      this.loads.get(def.id)?.abort()
      const load = new AbortController()
      this.loads.set(def.id, load)
      fetch(featureQueryUrl(def, box, zoom), { signal: load.signal })
        .then((r) => {
          if (!r.ok) throw new Error(String(r.status))
          return r.json()
        })
        .then((data: GeoJSON.FeatureCollection & { error?: unknown }) => {
          if (data.error || !Array.isArray(data.features)) throw new Error('Unexpected answer')
          ;(this.map.getSource(src(def.id)) as maplibregl.GeoJSONSource | undefined)?.setData(data)
          this.onNote(def.id, null)
        })
        .catch((err) => {
          if (load.signal.aborted) return
          void err
          this.onNote(def.id, 'This layer could not be loaded just now.')
        })
    }
  }

  private loadSmoke(id: string) {
    fetch('/api/layers/smoke')
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status))
        return r.json()
      })
      .then((data: { date: string | null; unavailable?: boolean; features: unknown[] }) => {
        ;(this.map.getSource(src(id)) as maplibregl.GeoJSONSource | undefined)?.setData(data as unknown as GeoJSON.FeatureCollection)
        this.onNote(id, data.unavailable || !data.date ? 'Smoke data could not be loaded just now.' : `Smoke as of ${data.date}${data.features.length ? '' : ': none over California'}.`)
      })
      .catch(() => this.onNote(id, 'Smoke data could not be loaded just now.'))
  }
}
