import { tilesIn, type Bbox, type Tile } from './geo'

/**
 * What a saved map area holds, so the trail map works with no signal: the map tiles for every
 * zoom from far out down to full detail, the elevation tiles that contours and shading are
 * drawn from, and the lettering.
 */

/** The map source has no detail beyond this zoom; closer views enlarge these tiles. */
export const MAP_MAX_ZOOM = 14
export const MAP_MIN_ZOOM = 6
/** Elevation tiles are fetched one zoom out from the view, and no deeper than this. */
export const DEM_MAX_ZOOM = 13
export const DEM_MIN_ZOOM = 5

/** The map server's rule for offline downloads: at most this much in one download. */
export const MAX_TILES_PER_DOWNLOAD = 3000
export const MAX_BYTES_PER_DOWNLOAD = 50_000_000
export const DOWNLOAD_PARALLEL = 4

export const DEM_URL = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png'
export const FONT_STACKS = ['Noto Sans Regular', 'Noto Sans Bold', 'Noto Sans Italic'] as const
/** Letter ranges the map labels use: Latin, accents, and punctuation such as dashes and quotes. */
export const FONT_RANGES = ['0-255', '256-511', '8192-8447'] as const

export const tilePath = (t: Tile) => `/api/map/tiles/${t.z}/${t.x}/${t.y}`
export const fontPath = (stack: string, range: string) => `/api/map/fonts/${encodeURIComponent(stack)}/${range}`
export const demUrl = (t: Tile) => DEM_URL.replace('{z}', String(t.z)).replace('{x}', String(t.x)).replace('{y}', String(t.y))

export type DownloadPlan = {
  mapTiles: Tile[]
  demTiles: Tile[]
  fonts: string[]
  /** A rough size before starting; the real size is counted as the download runs. */
  estimatedBytes: number
}

// Typical sizes in the Sierra: map tiles are small in the backcountry; elevation tiles are not.
const MAP_TILE_BYTES = 14_000
const DEM_TILE_BYTES = 110_000
const FONT_BYTES = 60_000

/** Everything needed to show `bbox` offline at every zoom. */
export function planDownload(bbox: Bbox): DownloadPlan {
  const mapTiles: Tile[] = []
  for (let z = MAP_MIN_ZOOM; z <= MAP_MAX_ZOOM; z++) mapTiles.push(...tilesIn(bbox, z))
  // Contours for a tile are drawn from its elevation tile and the eight around it, so pad by one.
  const demTiles: Tile[] = []
  for (let z = DEM_MIN_ZOOM; z <= DEM_MAX_ZOOM; z++) demTiles.push(...tilesIn(bbox, z, 1))
  const fonts = FONT_STACKS.flatMap((stack) => FONT_RANGES.map((range) => fontPath(stack, range)))
  return { mapTiles, demTiles, fonts, estimatedBytes: mapTiles.length * MAP_TILE_BYTES + demTiles.length * DEM_TILE_BYTES + fonts.length * FONT_BYTES }
}

export const planCount = (p: DownloadPlan) => p.mapTiles.length + p.demTiles.length + p.fonts.length

/** Why a plan cannot be downloaded in one go, or null when it can. */
export function planProblem(p: DownloadPlan): string | null {
  if (planCount(p) > MAX_TILES_PER_DOWNLOAD || p.estimatedBytes > MAX_BYTES_PER_DOWNLOAD) {
    return 'That area is too large to save in one go. Zoom in and save it as two or more smaller areas.'
  }
  return null
}

export function formatBytes(bytes: number): string {
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1000))} KB`
  if (bytes < 1_000_000_000) return `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`
  return `${(bytes / 1_000_000_000).toFixed(1)} GB`
}

export type SavedRegion = {
  id: string
  name: string
  bbox: Bbox
  bytes: number
  files: number
  savedAt: string
  /** Set when this is the trip map the admins chose (rather than an area an admin drew by hand). */
  trip?: { tripId: string; version: number }
}

export const REGION_CACHE_PREFIX = 'cf-map-'
export const SHELL_CACHE = 'cf-shell'
export const regionCacheName = (id: string) => `${REGION_CACHE_PREFIX}${id}`
