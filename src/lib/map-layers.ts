/**
 * Overlays for the admins' planning map (Admin → Map): fire, conditions and land boundaries.
 * All data stays at its public source; the map reads it live, so these need a connection.
 * Sources were checked on 2026-10-17 (see the scoping doc).
 */

export type LayerGroup = 'Fire' | 'Conditions' | 'Boundaries'

export type LayerDef =
  | { id: string; group: LayerGroup; label: string; hint: string; defaultOn: boolean; kind: 'feature'; url: string; where?: string; color: string; outline?: string; weight?: number; fillOpacity?: number; popup: (p: Record<string, unknown>) => string; minZoom?: number }
  | { id: string; group: LayerGroup; label: string; hint: string; defaultOn: boolean; kind: 'dynamic'; url: string; layers?: number[]; opacity: number; minZoom?: number; /** Redraw the server's layers in this color instead of the server's own. */ color?: string }
  | { id: string; group: LayerGroup; label: string; hint: string; defaultOn: boolean; kind: 'smoke' }

const thisYear = new Date().getFullYear()
export const RECENT_BURN_YEARS = 5

/**
 * The three fire layers, each in its own color so they can be told apart when all are on:
 * burning now is the heaviest, recent burns are crimson, older burn boundaries are orange.
 */
export const FIRE_COLORS = { active: '#ff3b1f', activeOutline: '#3b0a0a', recent: '#dc2626', older: '#f97316' } as const

const fmtAcres = (v: unknown) => (typeof v === 'number' ? `${Math.round(v).toLocaleString()} acres` : '')

export const BASEMAP = {
  url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}',
  attribution: 'USGS The National Map',
  maxZoom: 16,
}

export const MAP_LAYERS: LayerDef[] = [
  {
    id: 'active-fires',
    group: 'Fire',
    label: 'Active fires',
    hint: 'Current wildfire perimeters (NIFC)',
    defaultOn: true,
    kind: 'feature',
    url: 'https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Interagency_Perimeters_Current/FeatureServer/0',
    color: FIRE_COLORS.active,
    outline: FIRE_COLORS.activeOutline,
    weight: 2.5,
    fillOpacity: 0.45,
    popup: (p) => `<b>${p.poly_IncidentName ?? 'Fire'}</b><br>${fmtAcres(p.poly_GISAcres)}`,
  },
  {
    id: 'recent-burns',
    group: 'Fire',
    label: `Burns since ${thisYear - RECENT_BURN_YEARS}`,
    hint: 'Fire perimeters from recent years (CAL FIRE)',
    defaultOn: true,
    kind: 'feature',
    url: 'https://services1.arcgis.com/jUJYIo9tSA7EHvfZ/arcgis/rest/services/California_Fire_Perimeters_last_5_years_View/FeatureServer/0',
    where: `YEAR_ >= ${thisYear - RECENT_BURN_YEARS}`,
    color: FIRE_COLORS.recent,
    fillOpacity: 0.28,
    popup: (p) => `<b>${p.FIRE_NAME ?? 'Fire'} (${p.YEAR_ ?? '?'})</b><br>${fmtAcres(p.GIS_ACRES)}`,
  },
  {
    id: 'burn-severity',
    group: 'Fire',
    label: 'Burned areas, 2016 on',
    hint: 'Large-fire burn boundaries by year (MTBS, latest 2025)',
    defaultOn: false,
    kind: 'dynamic',
    url: 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MTBS_01/MapServer',
    // One layer per year, 2025 back to 2016. The server draws them in green; we ask for orange.
    layers: [84, 82, 80, 79, 77, 75, 73, 71, 69, 67],
    opacity: 0.9,
    color: FIRE_COLORS.older,
  },
  {
    id: 'smoke',
    group: 'Fire',
    label: 'Smoke',
    hint: 'Satellite-detected smoke, latest day (NOAA HMS)',
    defaultOn: false,
    kind: 'smoke',
  },
  {
    id: 'snow',
    group: 'Conditions',
    label: 'Snow depth',
    hint: 'Modeled snow depth, updated daily (NOAA NOHRSC)',
    defaultOn: false,
    kind: 'dynamic',
    url: 'https://mapservices.weather.noaa.gov/raster/rest/services/snow/NOHRSC_Snow_Analysis/MapServer',
    layers: [0],
    opacity: 0.6,
  },
  {
    id: 'wilderness',
    group: 'Boundaries',
    label: 'Wilderness areas',
    hint: 'Designated wilderness boundaries (USFS)',
    defaultOn: false,
    kind: 'dynamic',
    url: 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_Wilderness_01/MapServer',
    opacity: 0.45,
  },
  {
    id: 'forests',
    group: 'Boundaries',
    label: 'National forests',
    hint: 'National forest boundaries (USFS)',
    defaultOn: false,
    kind: 'dynamic',
    url: 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_ForestSystemBoundaries_01/MapServer',
    opacity: 0.4,
  },
  {
    id: 'parks',
    group: 'Boundaries',
    label: 'National parks',
    hint: 'Park boundaries (NPS)',
    defaultOn: false,
    kind: 'feature',
    url: 'https://services1.arcgis.com/fBc8EJBxQRMcHlei/arcgis/rest/services/NPS_Land_Resources_Division_Boundary_and_Tract_Data_Service/FeatureServer/2',
    color: '#2f5d3a',
    popup: (p) => `<b>${p.UNIT_NAME ?? 'National park'}</b>`,
  },
  {
    id: 'trails',
    group: 'Boundaries',
    label: 'Trails',
    hint: 'National forest trails (USFS); zoom in to see',
    defaultOn: false,
    kind: 'dynamic',
    url: 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_TrailNFSPublish_01/MapServer',
    opacity: 0.9,
    minZoom: 11,
  },
  {
    id: 'water',
    group: 'Boundaries',
    label: 'Lakes and streams',
    hint: 'USGS hydrography; zoom in to see',
    defaultOn: false,
    kind: 'dynamic',
    url: 'https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer',
    opacity: 0.8,
    minZoom: 11,
  },
]

export const LAYER_GROUPS: LayerGroup[] = ['Fire', 'Conditions', 'Boundaries']

export const SMOKE_COLORS = { Light: '#b9b9b9', Medium: '#8a8a8a', Heavy: '#555555' } as const

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

/**
 * ArcGIS "dynamic layers" request that redraws each listed layer as a polygon in `color`:
 * a solid outline with a light fill of the same color.
 */
export function recolored(layers: number[], color: string): string {
  const [r, g, b] = rgb(color)
  const symbol = { type: 'esriSFS', style: 'esriSFSSolid', color: [r, g, b, 56], outline: { type: 'esriSLS', style: 'esriSLSSolid', color: [r, g, b, 255], width: 1.5 } }
  return JSON.stringify(layers.map((id) => ({ id, source: { type: 'mapLayer', mapLayerId: id }, drawingInfo: { renderer: { type: 'simple', symbol } } })))
}

/** The color a layer is drawn in, for its swatch in the layer list; null when the server picks the colors. */
export function swatch(def: LayerDef): { fill: string; outline: string } | null {
  if (def.kind === 'feature') return { fill: def.color, outline: def.outline ?? def.color }
  if (def.kind === 'dynamic' && def.color) return { fill: def.color, outline: def.color }
  return null
}

/**
 * Address pattern for a server-drawn layer, as map tiles: the map fills in the box each tile
 * covers. `color` layers ask the server to redraw in that color.
 */
export function exportTileUrl(def: Extract<LayerDef, { kind: 'dynamic' }>): string {
  const params = ['bbox={bbox-epsg-3857}', 'bboxSR=3857', 'imageSR=3857', 'size=512,512', 'dpi=96', 'format=png32', 'transparent=true', 'f=image']
  if (def.color && def.layers) params.push(`dynamicLayers=${encodeURIComponent(recolored(def.layers, def.color))}`)
  else if (def.layers) params.push(`layers=show:${def.layers.join(',')}`)
  return `${def.url}/export?${params.join('&')}`
}

/**
 * Address that asks a feature layer for the shapes inside a box, as GeoJSON. Shapes are
 * simplified to about two screen pixels at `zoom`, so a wide view stays small.
 */
export function featureQueryUrl(def: Extract<LayerDef, { kind: 'feature' }>, [west, south, east, north]: [number, number, number, number], zoom: number): string {
  const degreesPerPixel = 360 / (512 * 2 ** zoom)
  const params = new URLSearchParams({
    where: def.where ?? '1=1',
    geometry: [west, south, east, north].map((n) => n.toFixed(4)).join(','),
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: '*',
    outSR: '4326',
    maxAllowableOffset: (degreesPerPixel * 2).toFixed(6),
    geometryPrecision: '5',
    f: 'geojson',
  })
  return `${def.url}/query?${params}`
}
