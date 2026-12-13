import { XMLParser } from 'fast-xml-parser'
import { MAX_GPX_BYTES, collectTracks, parseGpx, trackPoint, type GpxData, type TrackPoint } from './gpx'

/**
 * Reading a track file from any of the apps people record hikes with, not only a Garmin:
 *
 *   GPX      Garmin, AllTrails, Gaia GPS, CalTopo, Strava, Komoot, most watches
 *   KML/KMZ  Google Earth and My Maps, CalTopo, Gaia GPS
 *   GeoJSON  CalTopo, Gaia GPS, geojson.io
 *   TCX      Strava, and Garmin, Polar, Suunto and Coros watches
 *
 * Every format ends up as the same tracks and waypoints (see gpx.ts), so the map, the stats and
 * the offline download treat them alike. Files are read in the browser; only the tracks are sent.
 */

export const TRACK_FILE_ACCEPT = '.gpx,.kml,.kmz,.geojson,.json,.tcx,application/gpx+xml,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz,application/geo+json,application/json,application/xml,text/xml'
export const TRACK_FILE_KINDS = 'GPX, KML, KMZ, GeoJSON or TCX'

const EXTENSION = /\.(gpx|kml|kmz|geojson|json|tcx|xml)$/i
/** "Young Lakes 2019.kml" → "Young Lakes 2019" */
export const trackFileTitle = (fileName: string) => fileName.trim().replace(EXTENSION, '').trim()

type Node = Record<string, unknown>
const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : v && typeof v === 'object' && '#text' in v ? String((v as Node)['#text']) : '').trim()
const list = (v: unknown): Node[] => (Array.isArray(v) ? (v as Node[]) : v && typeof v === 'object' ? [v as Node] : [])
const plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
const points = (found: (TrackPoint | null)[]) => found.filter((p): p is TrackPoint => !!p)

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', removeNSPrefix: true, parseAttributeValue: false, parseTagValue: false, trimValues: true })

function parseXml(source: string, root: string, what: string): Node {
  let doc: Node
  try {
    doc = xml.parse(source) as Node
  } catch {
    throw new Error(`That file could not be read. Is it a ${what} file?`)
  }
  const top = doc?.[root]
  if (top === undefined) throw new Error(`That is not a ${what} file.`)
  return top && typeof top === 'object' ? (top as Node) : {}
}

// --- KML: Google Earth, My Maps, CalTopo, Gaia GPS ---------------------------------------

/** "-119.31,37.87,2650 -119.30,37.88,2660" → points. Longitude comes first in KML. */
const kmlCoordinates = (value: unknown) =>
  points(
    text(value)
      .split(/\s+/)
      .filter(Boolean)
      .map((tuple) => {
        const [lon, lat, ele] = tuple.split(',').map(Number)
        return trackPoint(lon, lat, ele)
      }),
  )

/** Every line inside a placemark: plain lines, lines grouped in a MultiGeometry, and recorded gx:Tracks. */
function kmlLines(node: Node): TrackPoint[][] {
  const lines: TrackPoint[][] = []
  for (const line of list(node.LineString)) lines.push(kmlCoordinates(line.coordinates))
  for (const track of list(node.Track)) {
    // A recorded track lists "lon lat ele" once per moment.
    const coords = Array.isArray(track.coord) ? track.coord : track.coord !== undefined ? [track.coord] : []
    lines.push(points(coords.map((c) => {
      const [lon, lat, ele] = text(c).split(/\s+/).map(Number)
      return trackPoint(lon, lat, ele)
    })))
  }
  for (const group of [...list(node.MultiGeometry), ...list(node.MultiTrack)]) lines.push(...kmlLines(group))
  return lines
}

export function parseKml(source: string, fallbackName = 'Track'): GpxData {
  const root = parseXml(source, 'kml', 'KML')
  const found = collectTracks(fallbackName)
  const walk = (node: Node) => {
    for (const placemark of list(node.Placemark)) {
      const name = text(placemark.name)
      const lines = kmlLines(placemark)
      if (lines.length) found.track(name, 'track', lines)
      for (const pin of list(placemark.Point)) {
        const [at] = kmlCoordinates(pin.coordinates)
        if (at) found.waypoint(name, at, plain(text(placemark.description)))
      }
    }
    // Folders and documents nest to any depth.
    for (const inner of [...list(node.Document), ...list(node.Folder)]) walk(inner)
  }
  walk(root)
  return found.done()
}

// --- GeoJSON: CalTopo, Gaia GPS --------------------------------------------------------------

type Geometry = { type?: string; coordinates?: unknown; geometries?: Geometry[] }
const position = (c: unknown) => (Array.isArray(c) ? trackPoint(Number(c[0]), Number(c[1]), c[2] == null ? null : Number(c[2])) : null)
const lineOf = (coords: unknown) => points(Array.isArray(coords) ? coords.map(position) : [])

export function parseGeoJson(source: string, fallbackName = 'Track'): GpxData {
  let doc: unknown
  try {
    doc = JSON.parse(source)
  } catch {
    throw new Error('That file could not be read. Is it a GeoJSON file?')
  }
  const found = collectTracks(fallbackName)
  const geometry = (g: Geometry | null | undefined, name: string, note: string) => {
    if (!g || typeof g !== 'object') return
    if (g.type === 'LineString') found.track(name, 'track', [lineOf(g.coordinates)])
    else if (g.type === 'MultiLineString') found.track(name, 'track', Array.isArray(g.coordinates) ? g.coordinates.map(lineOf) : [])
    else if (g.type === 'Point') {
      const at = position(g.coordinates)
      if (at) found.waypoint(name, at, note)
    } else if (g.type === 'MultiPoint') {
      for (const at of lineOf(g.coordinates)) found.waypoint(name, at, note)
    } else if (g.type === 'GeometryCollection') for (const inner of g.geometries ?? []) geometry(inner, name, note)
  }
  const feature = (f: unknown) => {
    const item = f as { type?: string; geometry?: Geometry; properties?: Record<string, unknown> | null; features?: unknown[] } | null
    if (!item || typeof item !== 'object') return
    if (item.type === 'FeatureCollection') return (item.features ?? []).forEach(feature)
    if (item.type === 'Feature') {
      const props = item.properties ?? {}
      return geometry(item.geometry, text(props.name) || text(props.title), plain(text(props.description) || text(props.desc)))
    }
    geometry(item as Geometry, '', '')
  }
  feature(doc)
  return found.done()
}

// --- TCX: Strava, and Garmin, Polar, Suunto and Coros watches ---------------------------------

const tcxPoint = (node: Node) => {
  const at = (node.Position ?? {}) as Node
  if (at.LatitudeDegrees === undefined) return null
  const ele = text(node.AltitudeMeters)
  return trackPoint(Number(text(at.LongitudeDegrees)), Number(text(at.LatitudeDegrees)), ele === '' ? null : Number(ele))
}

export function parseTcx(source: string, fallbackName = 'Track'): GpxData {
  const root = parseXml(source, 'TrainingCenterDatabase', 'TCX')
  const found = collectTracks(fallbackName)
  const segments = (tracks: unknown) => list(tracks).map((t) => points(list(t.Trackpoint).map(tcxPoint)))
  for (const activity of list((root.Activities as Node | undefined)?.Activity)) {
    // Each lap holds its own stretch of the recording.
    const lines = list(activity.Lap).flatMap((lap) => segments(lap.Track))
    found.track(text(activity.Notes), 'track', lines)
  }
  for (const course of list((root.Courses as Node | undefined)?.Course)) {
    found.track(text(course.Name), 'route', segments(course.Track))
    for (const mark of list(course.CoursePoint)) {
      const at = tcxPoint(mark)
      if (at) found.waypoint(text(mark.Name), at, text(mark.Notes))
    }
  }
  return found.done()
}

// --- KMZ: a zipped KML ------------------------------------------------------------------------

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open KMZ files. Save the file as KML or GPX and try again.')
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** The KML inside a KMZ. A KMZ is a zip; the map is its doc.kml, or the first .kml in it. */
export async function kmlFromKmz(bytes: Uint8Array): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // The list of files is at the end, after a marker.
  let end = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66_000); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i
      break
    }
  }
  if (end < 0) throw new Error('That KMZ file could not be opened.')
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const decoder = new TextDecoder()
  let best: { name: string; method: number; size: number; header: number } | null = null
  for (let n = 0; n < count && at + 46 <= bytes.length; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) break
    const method = view.getUint16(at + 10, true)
    const size = view.getUint32(at + 20, true)
    const nameLength = view.getUint16(at + 28, true)
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength))
    if (/\.kml$/i.test(name) && (!best || /(^|\/)doc\.kml$/i.test(name))) best = { name, method, size, header: view.getUint32(at + 42, true) }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  if (!best) throw new Error('That KMZ file has no map in it.')
  const start = best.header + 30 + view.getUint16(best.header + 26, true) + view.getUint16(best.header + 28, true)
  const packed = bytes.subarray(start, start + best.size)
  if (best.method === 0) return decoder.decode(packed)
  if (best.method !== 8) throw new Error('That KMZ file is packed in a way that cannot be opened. Save it as KML and try again.')
  return decoder.decode(await inflate(packed))
}

// --- Any of them --------------------------------------------------------------------------------

type Kind = 'gpx' | 'kml' | 'geojson' | 'tcx'

/** What kind of file this is: by what is in it first, since apps are careless with file names. */
function kindOf(fileName: string, source: string): Kind | null {
  const head = source.slice(0, 4000)
  if (/<gpx[\s>]/i.test(head)) return 'gpx'
  if (/<kml[\s>]/i.test(head)) return 'kml'
  if (/<TrainingCenterDatabase[\s>]/i.test(head)) return 'tcx'
  if (/^\s*[{[]/.test(head)) return 'geojson'
  const ext = fileName.toLowerCase().match(/\.([a-z]+)$/)?.[1]
  return ext === 'gpx' || ext === 'kml' || ext === 'tcx' ? ext : ext === 'geojson' || ext === 'json' ? 'geojson' : null
}

export function parseTrackText(fileName: string, source: string): GpxData {
  if (source.length > MAX_GPX_BYTES) throw new Error('That file is too large. Track files up to 12 MB can be read.')
  const name = trackFileTitle(fileName) || 'Track'
  const kind = kindOf(fileName, source)
  if (kind === 'gpx') return parseGpx(source, name)
  if (kind === 'kml') return parseKml(source, name)
  if (kind === 'geojson') return parseGeoJson(source, name)
  if (kind === 'tcx') return parseTcx(source, name)
  throw new Error(`That kind of file cannot be read. Export the track as ${TRACK_FILE_KINDS} from the app it came from.`)
}

/** Read a track file a person chose, whichever supported format it is in. */
export async function readTrackFile(file: { name: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> }): Promise<GpxData> {
  if (file.size > MAX_GPX_BYTES) throw new Error('That file is too large. Track files up to 12 MB can be read.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  // Zip files start "PK"; a KMZ is one.
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return parseTrackText(file.name.replace(/\.kmz$/i, '.kml'), await kmlFromKmz(bytes))
  // Garmin's own FIT recordings are not text; they carry ".FIT" a few bytes in.
  if (/\.fit$/i.test(file.name) || (bytes[8] === 0x2e && bytes[9] === 0x46 && bytes[10] === 0x49 && bytes[11] === 0x54)) {
    throw new Error(`FIT files cannot be read. Export the activity as GPX from the app or watch site it came from.`)
  }
  return parseTrackText(file.name, new TextDecoder().decode(bytes))
}
