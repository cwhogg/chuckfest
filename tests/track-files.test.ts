import { describe, expect, it } from 'vitest'
import { describeAction } from '@/lib/activity-text'
import { cleanGpxData } from '@/lib/gpx'
import { kmlFromKmz, parseGeoJson, parseKml, parseTcx, parseTrackText, readTrackFile, trackFileTitle } from '@/lib/track-files'
import { cleanTrackLabel, trackLabel } from '@/lib/track-labels'

// The same short walk in every format: trailhead to a lake, about 2.3 miles and 430 m of climb.
const A = { lon: -119.3391, lat: 37.8773, ele: 2620 }
const B = { lon: -119.342, lat: 37.91, ele: 3050 }

const GPX = `<?xml version="1.0"?><gpx creator="AllTrails" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Hike in</name><trkseg>
<trkpt lat="${A.lat}" lon="${A.lon}"><ele>${A.ele}</ele></trkpt><trkpt lat="${B.lat}" lon="${B.lon}"><ele>${B.ele}</ele></trkpt></trkseg></trk></gpx>`

const KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><name>Young Lakes</name>
<Folder><name>Lines</name>
  <Placemark><name>Hike in</name><LineString><coordinates>
    ${A.lon},${A.lat},${A.ele} ${B.lon},${B.lat},${B.ele}
  </coordinates></LineString></Placemark>
  <Placemark><name>Day hike</name><MultiGeometry>
    <LineString><coordinates>${B.lon},${B.lat},${B.ele} -119.33,37.93,3300</coordinates></LineString>
    <LineString><coordinates>-119.33,37.93,3300 -119.32,37.95</coordinates></LineString>
  </MultiGeometry></Placemark>
  <Placemark><name>Recorded</name><gx:Track><when>2019-07-11T15:00:00Z</when><gx:coord>${A.lon} ${A.lat} ${A.ele}</gx:coord><when>2019-07-11T16:00:00Z</when><gx:coord>${B.lon} ${B.lat} ${B.ele}</gx:coord></gx:Track></Placemark>
</Folder>
<Placemark><name>Camp</name><description><![CDATA[<b>Lower</b> lake, north shore]]></description><Point><coordinates>${B.lon},${B.lat},${B.ele}</coordinates></Point></Placemark>
<Placemark><name>An area</name><Polygon><outerBoundaryIs><LinearRing><coordinates>0,0 1,0 1,1 0,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
</Document></kml>`

const GEOJSON = JSON.stringify({
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { title: 'Hike in' }, geometry: { type: 'LineString', coordinates: [[A.lon, A.lat, A.ele], [B.lon, B.lat, B.ele]] } },
    { type: 'Feature', properties: { name: 'Two parts' }, geometry: { type: 'MultiLineString', coordinates: [[[A.lon, A.lat], [B.lon, B.lat]], [[B.lon, B.lat], [-119.33, 37.93]]] } },
    { type: 'Feature', properties: { name: 'Camp', description: 'North shore' }, geometry: { type: 'Point', coordinates: [B.lon, B.lat, B.ele] } },
    { type: 'Feature', properties: { name: 'An area' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
  ],
})

const TCX = `<?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Other"><Id>2019-07-11T15:00:00Z</Id>
<Lap StartTime="2019-07-11T15:00:00Z"><Track>
<Trackpoint><Time>2019-07-11T15:00:00Z</Time><Position><LatitudeDegrees>${A.lat}</LatitudeDegrees><LongitudeDegrees>${A.lon}</LongitudeDegrees></Position><AltitudeMeters>${A.ele}</AltitudeMeters></Trackpoint>
<Trackpoint><Time>2019-07-11T15:10:00Z</Time></Trackpoint>
<Trackpoint><Time>2019-07-11T16:00:00Z</Time><Position><LatitudeDegrees>${B.lat}</LatitudeDegrees><LongitudeDegrees>${B.lon}</LongitudeDegrees></Position><AltitudeMeters>${B.ele}</AltitudeMeters></Trackpoint>
</Track></Lap></Activity></Activities></TrainingCenterDatabase>`

const first = (line: [number, number, number | null][]) => line[0]

/** A zip with one file in it, stored as is or deflated: just enough of the format to be a real KMZ. */
async function zip(name: string, content: string, deflate: boolean): Promise<Uint8Array> {
  const raw = new TextEncoder().encode(content)
  const packed = deflate ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()) : raw
  const file = new TextEncoder().encode(name)
  const local = new DataView(new ArrayBuffer(30))
  local.setUint32(0, 0x04034b50, true)
  local.setUint16(8, deflate ? 8 : 0, true)
  local.setUint32(18, packed.length, true)
  local.setUint32(22, raw.length, true)
  local.setUint16(26, file.length, true)
  const central = new DataView(new ArrayBuffer(46))
  central.setUint32(0, 0x02014b50, true)
  central.setUint16(10, deflate ? 8 : 0, true)
  central.setUint32(20, packed.length, true)
  central.setUint32(24, raw.length, true)
  central.setUint16(28, file.length, true)
  central.setUint32(42, 0, true)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, 1, true)
  end.setUint16(10, 1, true)
  end.setUint32(12, 46 + file.length, true)
  end.setUint32(16, 30 + file.length + packed.length, true)
  const parts = [new Uint8Array(local.buffer), file, packed, new Uint8Array(central.buffer), file, new Uint8Array(end.buffer)]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

const asFile = (name: string, bytes: Uint8Array) => ({ name, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer })
const textFile = (name: string, content: string) => asFile(name, new TextEncoder().encode(content))

describe('track files from any app', () => {
  it('reads KML: lines, grouped lines, recorded tracks and pins, through folders, and skips areas', () => {
    const data = parseKml(KML)
    expect(data.tracks.map((t) => [t.name, t.lines.length])).toEqual([
      ['Hike in', 1],
      ['Day hike', 2],
      ['Recorded', 1],
    ])
    expect(first(data.tracks[0].lines[0])).toEqual([A.lon, A.lat, A.ele])
    // A point with no elevation is kept, with none.
    expect(data.tracks[1].lines[1][1]).toEqual([-119.32, 37.95, null])
    expect(data.tracks[2].lines[0][1]).toEqual([B.lon, B.lat, B.ele])
    expect(data.tracks[0].stats.miles).toBeGreaterThan(2)
    expect(data.tracks[0].stats.gainFt).toBe(1411)
    expect(data.waypoints).toEqual([{ name: 'Camp', lon: B.lon, lat: B.lat, ele: B.ele, note: 'Lower lake, north shore' }])
    // What it produces is what the server accepts.
    expect(cleanGpxData(data).tracks).toHaveLength(3)
  })

  it('reads GeoJSON: lines, multi-part lines and points', () => {
    const data = parseGeoJson(GEOJSON)
    expect(data.tracks.map((t) => [t.name, t.lines.length])).toEqual([
      ['Hike in', 1],
      ['Two parts', 2],
    ])
    expect(first(data.tracks[0].lines[0])).toEqual([A.lon, A.lat, A.ele])
    expect(data.waypoints).toEqual([{ name: 'Camp', lon: B.lon, lat: B.lat, ele: B.ele, note: 'North shore' }])
    // A bare geometry, with no feature around it, is read too, and named after the file.
    expect(parseGeoJson(JSON.stringify({ type: 'LineString', coordinates: [[A.lon, A.lat], [B.lon, B.lat]] }), 'From Gaia').tracks[0].name).toBe('From Gaia')
  })

  it('reads TCX from a watch, skipping moments with no position', () => {
    const data = parseTcx(TCX, 'Morning hike')
    expect(data.tracks).toHaveLength(1)
    expect(data.tracks[0].name).toBe('Morning hike')
    expect(data.tracks[0].lines[0]).toEqual([
      [A.lon, A.lat, A.ele],
      [B.lon, B.lat, B.ele],
    ])
  })

  it('opens a KMZ, whether the map inside is stored or compressed', async () => {
    for (const deflate of [false, true]) {
      const bytes = await zip('doc.kml', KML, deflate)
      expect(await kmlFromKmz(bytes)).toBe(KML)
      const data = await readTrackFile(asFile('Young Lakes.kmz', bytes))
      expect(data.tracks.map((t) => t.name)).toEqual(['Hike in', 'Day hike', 'Recorded'])
    }
    await expect(kmlFromKmz(await zip('photo.jpg', 'not a map', false))).rejects.toThrow(/no map in it/)
    await expect(kmlFromKmz(new Uint8Array([0x50, 0x4b, 1, 2, 3]))).rejects.toThrow(/could not be opened/)
  })

  it('goes by what is in the file, not its name, and says plainly what it cannot read', async () => {
    // A GPX from another app, a KML called .xml, GeoJSON called .json: all read.
    expect((await readTrackFile(textFile('alltrails-export.gpx', GPX))).tracks[0].name).toBe('Hike in')
    expect(parseTrackText('export.xml', KML).tracks).toHaveLength(3)
    expect(parseTrackText('caltopo.json', GEOJSON).tracks).toHaveLength(2)
    expect(parseTrackText('activity.tcx', TCX).tracks).toHaveLength(1)

    expect(() => parseTrackText('notes.txt', 'Just some words')).toThrow('That kind of file cannot be read. Export the track as GPX, KML, KMZ, GeoJSON or TCX from the app it came from.')
    await expect(readTrackFile(textFile('morning.fit', '\u000e\u0010binary'))).rejects.toThrow(/FIT files cannot be read. Export the activity as GPX/)
    expect(() => parseKml('<kml><Document><name>Empty</name></Document></kml>')).toThrow('No tracks, routes or waypoints were found in that file.')
    expect(() => parseGeoJson('{ not json')).toThrow(/Is it a GeoJSON file/)
    expect(() => parseKml('<gpx></gpx>')).toThrow('That is not a KML file.')
    // Points that are nowhere on Earth are dropped rather than drawn.
    expect(parseKml('<kml><Placemark><LineString><coordinates>500,95 -119.3,37.9 -119.31,37.91 abc,def</coordinates></LineString></Placemark></kml>').tracks[0].lines[0]).toHaveLength(2)
  })

  it('takes the title from the file name', () => {
    expect(trackFileTitle('Young Lakes 2019.kmz')).toBe('Young Lakes 2019')
    expect(trackFileTitle(' ediza.GeoJSON ')).toBe('ediza')
    expect(trackFileTitle('activity_123.tcx')).toBe('activity_123')
  })
})

describe('the year and place on a track', () => {
  it('reads as "2019 · Young Lakes", and makes do with whichever half is known', () => {
    expect(trackLabel({ year: 2019, location: 'Young Lakes, Yosemite' })).toBe('2019 · Young Lakes, Yosemite')
    expect(trackLabel({ year: 2019, location: null })).toBe('2019')
    expect(trackLabel({ year: null, location: 'Young Lakes' })).toBe('Young Lakes')
    expect(trackLabel({})).toBeNull()
  })

  it('is tidied on the way in', () => {
    expect(cleanTrackLabel({ year: 2019, location: '  Young   Lakes ' })).toEqual({ year: 2019, location: 'Young Lakes' })
    expect(cleanTrackLabel({ year: '2019' as never, location: 'x'.repeat(200) })).toEqual({ year: 2019, location: 'x'.repeat(80) })
    expect(cleanTrackLabel({ year: 1850, location: '' })).toEqual({ year: null, location: null })
    expect(cleanTrackLabel(null)).toEqual({ year: null, location: null })
  })

  it('shows in Activity', () => {
    expect(describeAction('map.track_add', { name: 'young-lakes', year: 2019, location: 'Young Lakes', tracks: 2, waypoints: 1 })).toBe('Shared the track file young-lakes on the map, from 2019 · Young Lakes (2 tracks, 1 waypoint)')
    expect(describeAction('map.track_add', { name: 'Yosemite', tracks: 2, waypoints: 0 })).toBe('Shared the track file Yosemite on the map (2 tracks, 0 waypoints)')
    expect(describeAction('map.track_label', { name: 'Yosemite', year: 2019, location: 'Young Lakes' })).toBe('Labelled the track file Yosemite as 2019 · Young Lakes')
  })
})
