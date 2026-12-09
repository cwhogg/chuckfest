import 'server-only'

/**
 * Where the trail map's tiles and lettering come from: OpenFreeMap, a free public server of
 * OpenStreetMap data. Browsers ask this app, and this app asks OpenFreeMap, for two reasons:
 * the map's address stays the same when their weekly data version changes (so a saved offline
 * map keeps working), and requests carry a name for this app, which OpenFreeMap asks of apps
 * that download areas for offline use. To serve the map from our own files instead, change
 * these two functions.
 */

const TILEJSON = 'https://tiles.openfreemap.org/planet'
const FONTS = 'https://tiles.openfreemap.org/fonts'
/** A name for this app, without contact details. */
const USER_AGENT = 'trailcrew-offline-map/1.0'

/** Tiles are only served for the western US, so this is not a free map server for the world. */
const WEST = -126
const EAST = -112
const SOUTH = 31
const NORTH = 44
export const SOURCE_MAX_ZOOM = 14

const headers = { 'User-Agent': USER_AGENT }

/** The tile address pattern for this week's data, looked up at most once an hour. */
async function tileTemplate(): Promise<string> {
  const res = await fetch(TILEJSON, { headers, next: { revalidate: 3600 }, signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`Map source answered ${res.status}`)
  const json = (await res.json()) as { tiles?: string[] }
  const template = json.tiles?.[0]
  if (!template || !template.startsWith('https://tiles.openfreemap.org/')) throw new Error('Map source gave no tile address')
  return template
}

const lon = (x: number, z: number) => (x / 2 ** z) * 360 - 180
const lat = (y: number, z: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI

export function tileAllowed(z: number, x: number, y: number): boolean {
  if (![z, x, y].every(Number.isInteger) || z < 0 || z > SOURCE_MAX_ZOOM || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) return false
  // The tile must touch the western US box.
  return lon(x + 1, z) >= WEST && lon(x, z) <= EAST && lat(y, z) >= SOUTH && lat(y + 1, z) <= NORTH
}

/** One vector tile, or null where the source has none (open ocean, or outside its data). */
export async function fetchTile(z: number, x: number, y: number): Promise<ArrayBuffer | null> {
  const url = (await tileTemplate()).replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))
  const res = await fetch(url, { headers, cache: 'no-store', signal: AbortSignal.timeout(12000) })
  if (res.status === 404 || res.status === 204) return null
  if (!res.ok) throw new Error(`Map source answered ${res.status}`)
  return res.arrayBuffer()
}

export const FONT_STACKS = ['Noto Sans Regular', 'Noto Sans Bold', 'Noto Sans Italic']

export async function fetchGlyphs(stack: string, range: string): Promise<ArrayBuffer | null> {
  if (!FONT_STACKS.includes(stack) || !/^\d{1,5}-\d{1,5}$/.test(range)) return null
  const res = await fetch(`${FONTS}/${encodeURIComponent(stack)}/${range}.pbf`, { headers, cache: 'no-store', signal: AbortSignal.timeout(12000) })
  if (!res.ok) return null
  return res.arrayBuffer()
}
