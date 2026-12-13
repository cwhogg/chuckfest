import { XMLParser } from 'fast-xml-parser'
import { FEET_PER_METER, METERS_PER_MILE, bboxOf, distanceMeters, unionBbox, type Bbox } from './geo'
import { difficulty, type Difficulty } from './shenandoah'

/** Longitude, latitude, and elevation in meters when the file has it. */
export type TrackPoint = [lon: number, lat: number, ele: number | null]

export type TrackStats = {
  miles: number
  /** Null when the file has no elevations. */
  gainFt: number | null
  lossFt: number | null
  highFt: number | null
  lowFt: number | null
}

export type GpxTrack = { name: string; kind: 'track' | 'route'; lines: TrackPoint[][]; stats: TrackStats }
export type GpxWaypoint = { name: string; lon: number; lat: number; ele: number | null; note: string | null }
export type GpxData = { tracks: GpxTrack[]; waypoints: GpxWaypoint[] }

export const MAX_GPX_BYTES = 12_000_000
/** Tracks are thinned to at most this many points each when they are stored. */
export const MAX_POINTS_PER_TRACK = 4000
const MAX_TRACKS = 60
const MAX_WAYPOINTS = 500

const LIST_TAGS = new Set(['trk', 'trkseg', 'trkpt', 'rte', 'rtept', 'wpt'])
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: true,
  isArray: (name) => LIST_TAGS.has(name),
})

type Node = Record<string, unknown>
const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : v && typeof v === 'object' && '#text' in v ? String((v as Node)['#text']) : '').trim()
const list = (v: unknown): Node[] => (Array.isArray(v) ? (v as Node[]) : [])

function point(node: Node): TrackPoint | null {
  const lon = Number(node['@_lon'])
  const lat = Number(node['@_lat'])
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  const ele = text(node.ele)
  const meters = ele === '' ? NaN : Number(ele)
  return [lon, lat, Number.isFinite(meters) ? meters : null]
}

/**
 * Climbing and descending in meters, ignoring wobble: a rise or fall only counts once it
 * passes `threshold`, which keeps GPS noise from adding up to phantom gain.
 */
function climb(points: TrackPoint[], threshold = 5): { gain: number; loss: number } {
  let gain = 0
  let loss = 0
  let anchor: number | null = null
  for (const [, , ele] of points) {
    if (ele == null) continue
    if (anchor == null) {
      anchor = ele
      continue
    }
    const delta = ele - anchor
    if (delta >= threshold) {
      gain += delta
      anchor = ele
    } else if (delta <= -threshold) {
      loss -= delta
      anchor = ele
    }
  }
  return { gain, loss }
}

export function statsFor(lines: TrackPoint[][]): TrackStats {
  let meters = 0
  let gain = 0
  let loss = 0
  let high = -Infinity
  let low = Infinity
  let withEle = 0
  let total = 0
  for (const line of lines) {
    for (let i = 0; i < line.length; i++) {
      total++
      if (i > 0) meters += distanceMeters([line[i - 1][0], line[i - 1][1]], [line[i][0], line[i][1]])
      const ele = line[i][2]
      if (ele != null) {
        withEle++
        if (ele > high) high = ele
        if (ele < low) low = ele
      }
    }
    const c = climb(line)
    gain += c.gain
    loss += c.loss
  }
  // Elevation counts only when most of the track has it.
  const hasEle = total > 0 && withEle / total > 0.8
  const ft = (m: number) => Math.round(m * FEET_PER_METER)
  return {
    miles: Math.round((meters / METERS_PER_MILE) * 100) / 100,
    gainFt: hasEle ? ft(gain) : null,
    lossFt: hasEle ? ft(loss) : null,
    highFt: hasEle ? ft(high) : null,
    lowFt: hasEle ? ft(low) : null,
  }
}

/** Shenandoah difficulty for a track, adjusted for the highest point on it. Null without elevations. */
export function trackDifficulty(stats: TrackStats): Difficulty | null {
  if (stats.gainFt == null) return null
  return difficulty(stats.miles, stats.gainFt, stats.highFt)
}

/** Keep every nth point so a long recording stays small; the first and last points always stay. */
function thin(line: TrackPoint[], max: number): TrackPoint[] {
  if (line.length <= max) return line
  const step = (line.length - 1) / (max - 1)
  return Array.from({ length: max }, (_, i) => line[Math.round(i * step)])
}

const round = ([lon, lat, ele]: TrackPoint): TrackPoint => [Number(lon.toFixed(6)), Number(lat.toFixed(6)), ele == null ? null : Math.round(ele * 10) / 10]

/**
 * Read a GPX file: tracks (with their segments), routes and waypoints. Stats are measured on
 * every point in the file, then the lines are thinned for storage. Throws a message a person
 * can act on when the file is not GPX or holds nothing to show.
 */
export function parseGpx(xml: string, fallbackName = 'Track'): GpxData {
  if (xml.length > MAX_GPX_BYTES) throw new Error('That file is too large. Track files up to 12 MB can be read.')
  let doc: Node
  try {
    doc = parser.parse(xml) as Node
  } catch {
    throw new Error('That file could not be read. Is it a GPX file?')
  }
  if (!doc || typeof doc !== 'object' || !('gpx' in doc)) throw new Error('That is not a GPX file.')
  // An empty <gpx/> parses to an empty string rather than an object.
  const root: Node = doc.gpx && typeof doc.gpx === 'object' ? (doc.gpx as Node) : {}

  const found = collectTracks(fallbackName)
  for (const trk of list(root.trk)) {
    found.track(text(trk.name), 'track', list(trk.trkseg).map((seg) => list(seg.trkpt).map(point).filter((p): p is TrackPoint => !!p)))
  }
  for (const rte of list(root.rte)) {
    found.track(text(rte.name), 'route', [list(rte.rtept).map(point).filter((p): p is TrackPoint => !!p)])
  }
  for (const wpt of list(root.wpt)) {
    const p = point(wpt)
    if (p) found.waypoint(text(wpt.name), p, text(wpt.desc) || text(wpt.cmt))
  }
  return found.done()
}

/**
 * Gathers what a track file holds, whatever its format (see track-files.ts for the others):
 * stats are measured on every point, then the lines are thinned for storage. `done` throws a
 * message a person can act on when nothing was found.
 */
export function collectTracks(fallbackName = 'Track') {
  const tracks: GpxTrack[] = []
  const waypoints: GpxWaypoint[] = []
  return {
    track(name: string, kind: 'track' | 'route', rawLines: TrackPoint[][]) {
      const full = rawLines.filter((l) => l.length > 1)
      if (!full.length || tracks.length >= MAX_TRACKS) return
      const stats = statsFor(full)
      const share = Math.max(2, Math.floor(MAX_POINTS_PER_TRACK / full.length))
      tracks.push({ name: name.slice(0, 120) || `${fallbackName}${tracks.length ? ` ${tracks.length + 1}` : ''}`, kind, lines: full.map((l) => thin(l, share).map(round)), stats })
    },
    waypoint(name: string, at: TrackPoint, note = '') {
      if (waypoints.length >= MAX_WAYPOINTS) return
      const [lon, lat, ele] = round(at)
      waypoints.push({ name: name.slice(0, 120) || 'Waypoint', lon, lat, ele, note: note.slice(0, 300) || null })
    },
    done(): GpxData {
      if (!tracks.length && !waypoints.length) throw new Error('No tracks, routes or waypoints were found in that file.')
      return { tracks, waypoints }
    },
  }
}

/** A point from numbers read out of a file, or null when it is not a place on Earth. */
export function trackPoint(lon: number, lat: number, ele?: number | null): TrackPoint | null {
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return [lon, lat, ele != null && Number.isFinite(ele) && ele > -500 && ele < 9000 ? ele : null]
}

/**
 * Check track data that arrived from a browser before it is stored: the shape, the ranges,
 * and the size. Stats are measured again here rather than trusted.
 */
export function cleanGpxData(input: unknown): GpxData {
  const data = input as Partial<GpxData> | null
  if (!data || !Array.isArray(data.tracks) || !Array.isArray(data.waypoints)) throw new Error('That track could not be read.')
  if (data.tracks.length > MAX_TRACKS || data.waypoints.length > MAX_WAYPOINTS) throw new Error('That file has too many tracks or waypoints.')
  const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
  const pt = (p: unknown): TrackPoint => {
    if (!Array.isArray(p) || !num(p[0], -180, 180) || !num(p[1], -90, 90) || !(p[2] === null || num(p[2], -500, 9000))) throw new Error('That track has a point that is not on the map.')
    return [p[0], p[1], p[2]]
  }
  const tracks = data.tracks.map((t): GpxTrack => {
    if (!t || !Array.isArray(t.lines)) throw new Error('That track could not be read.')
    const lines = t.lines.map((l) => {
      if (!Array.isArray(l) || l.length < 2 || l.length > MAX_POINTS_PER_TRACK) throw new Error('That track could not be read.')
      return l.map(pt)
    })
    if (lines.reduce((n, l) => n + l.length, 0) > MAX_POINTS_PER_TRACK * 2) throw new Error('That track has too many points.')
    const given = t.stats as TrackStats | undefined
    const measured = statsFor(lines)
    // Thinning shortens a line slightly, so the stats measured on the full file are kept when they are close.
    const stats = given && num(given.miles, 0, 2000) && Math.abs(given.miles - measured.miles) <= Math.max(0.5, measured.miles * 0.25) ? { ...measured, ...cleanStats(given) } : measured
    return { name: String(t.name ?? 'Track').slice(0, 120), kind: t.kind === 'route' ? 'route' : 'track', lines, stats }
  })
  const waypoints = data.waypoints.map((w): GpxWaypoint => {
    if (!w || !num(w.lon, -180, 180) || !num(w.lat, -90, 90)) throw new Error('That file has a waypoint that is not on the map.')
    return { name: String(w.name ?? 'Waypoint').slice(0, 120), lon: w.lon, lat: w.lat, ele: num(w.ele, -500, 9000) ? w.ele : null, note: w.note ? String(w.note).slice(0, 300) : null }
  })
  if (!tracks.length && !waypoints.length) throw new Error('No tracks, routes or waypoints were found in that file.')
  return { tracks, waypoints }
}

function cleanStats(s: TrackStats): TrackStats {
  const n = (v: unknown, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= -1500 && v <= hi ? Math.round(v) : null)
  return { miles: Math.round(s.miles * 100) / 100, gainFt: n(s.gainFt, 200_000), lossFt: n(s.lossFt, 200_000), highFt: n(s.highFt, 30_000), lowFt: n(s.lowFt, 30_000) }
}

export function gpxBbox(data: GpxData): Bbox | null {
  return unionBbox([...data.tracks.map((t) => bboxOf(t.lines.flat())), bboxOf(data.waypoints.map((w) => [w.lon, w.lat] as [number, number]))])
}

/** "6.2 mi · 1,940 ft gain · high point 9,900 ft" */
export function statsLine(stats: TrackStats): string {
  return [`${stats.miles} mi`, stats.gainFt != null && `${stats.gainFt.toLocaleString('en-US')} ft gain`, stats.highFt != null && `high point ${stats.highFt.toLocaleString('en-US')} ft`]
    .filter(Boolean)
    .join(' · ')
}
