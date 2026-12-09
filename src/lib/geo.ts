/** Small map maths shared by the trail map: distances, boxes and web-map tile numbers. */

export type LngLat = [lon: number, lat: number]
/** West, south, east, north in degrees. */
export type Bbox = [west: number, south: number, east: number, north: number]

const EARTH_RADIUS_M = 6_371_008.8
export const METERS_PER_MILE = 1609.344
export const FEET_PER_METER = 3.28084
const rad = (deg: number) => (deg * Math.PI) / 180

/** Great-circle distance in meters. */
export function distanceMeters(a: LngLat, b: LngLat): number {
  const dLat = rad(b[1] - a[1])
  const dLon = rad(b[0] - a[0])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function bboxOf(points: Iterable<readonly [number, number, ...unknown[]]>): Bbox | null {
  let w = Infinity
  let s = Infinity
  let e = -Infinity
  let n = -Infinity
  for (const [lon, lat] of points) {
    if (lon < w) w = lon
    if (lon > e) e = lon
    if (lat < s) s = lat
    if (lat > n) n = lat
  }
  return Number.isFinite(w) ? [w, s, e, n] : null
}

export function unionBbox(boxes: (Bbox | null)[]): Bbox | null {
  const real = boxes.filter((b): b is Bbox => !!b)
  if (!real.length) return null
  return [Math.min(...real.map((b) => b[0])), Math.min(...real.map((b) => b[1])), Math.max(...real.map((b) => b[2])), Math.max(...real.map((b) => b[3]))]
}

/** Grow a box by a distance on every side. */
export function padBbox([w, s, e, n]: Bbox, miles: number): Bbox {
  const dLat = (miles * METERS_PER_MILE) / 111_320
  const dLon = dLat / Math.max(0.2, Math.cos(rad((s + n) / 2)))
  return [w - dLon, Math.max(-85, s - dLat), e + dLon, Math.min(85, n + dLat)]
}

/** Width and height of a box in miles, measured through its middle. */
export function bboxSizeMiles([w, s, e, n]: Bbox): { width: number; height: number } {
  const midLat = (s + n) / 2
  return { width: distanceMeters([w, midLat], [e, midLat]) / METERS_PER_MILE, height: distanceMeters([w, s], [w, n]) / METERS_PER_MILE }
}

export type Tile = { z: number; x: number; y: number }

export function tileAt(lon: number, lat: number, z: number): Tile {
  const n = 2 ** z
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat))
  const x = Math.floor(((lon + 180) / 360) * n)
  const y = Math.floor(((1 - Math.log(Math.tan(rad(clampedLat)) + 1 / Math.cos(rad(clampedLat))) / Math.PI) / 2) * n)
  return { z, x: Math.max(0, Math.min(n - 1, x)), y: Math.max(0, Math.min(n - 1, y)) }
}

/** Every tile at one zoom that touches a box, with `pad` extra tiles on each side. */
export function tilesIn([w, s, e, n]: Bbox, z: number, pad = 0): Tile[] {
  const max = 2 ** z - 1
  const a = tileAt(w, n, z)
  const b = tileAt(e, s, z)
  const out: Tile[] = []
  for (let x = Math.max(0, a.x - pad); x <= Math.min(max, b.x + pad); x++) {
    for (let y = Math.max(0, a.y - pad); y <= Math.min(max, b.y + pad); y++) out.push({ z, x, y })
  }
  return out
}
