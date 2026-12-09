import { describe, expect, it, vi } from 'vitest'
import { bboxSizeMiles, distanceMeters, padBbox, tileAt, tilesIn, type Bbox } from '@/lib/geo'
import { cleanGpxData, gpxBbox, parseGpx, statsFor, statsLine, trackDifficulty, type TrackPoint } from '@/lib/gpx'
import { ForegroundGps, type GpsState } from '@/lib/gps'
import { MAX_TILES_PER_DOWNLOAD, formatBytes, planCount, planDownload, planProblem, tilePath } from '@/lib/offline-map'

const GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
  <wpt lat="37.8773" lon="-119.3391"><ele>2620</ele><name>Dog Lake trailhead</name><desc>Parking &amp; bear boxes</desc></wpt>
  <wpt lat="37.9340" lon="-119.3380"><name>Lower Young Lake</name></wpt>
  <trk><name>Hike in</name>
    <trkseg>
      <trkpt lat="37.8773" lon="-119.3391"><ele>2620</ele></trkpt>
      <trkpt lat="37.8900" lon="-119.3400"><ele>2800</ele></trkpt>
      <trkpt lat="37.9100" lon="-119.3420"><ele>3050</ele></trkpt>
    </trkseg>
    <trkseg>
      <trkpt lat="37.9100" lon="-119.3420"><ele>3050</ele></trkpt>
      <trkpt lat="37.9340" lon="-119.3380"><ele>3020</ele></trkpt>
    </trkseg>
  </trk>
  <trk><name>No points</name><trkseg></trkseg></trk>
  <rte><name>Ragged Peak</name>
    <rtept lat="37.9340" lon="-119.3380"/><rtept lat="37.9270" lon="-119.3470"/>
  </rte>
</gpx>`

describe('reading GPX files', () => {
  it('reads tracks with their segments, routes and waypoints', () => {
    const data = parseGpx(GPX)
    expect(data.tracks.map((t) => [t.name, t.kind, t.lines.map((l) => l.length)])).toEqual([
      ['Hike in', 'track', [3, 2]],
      ['Ragged Peak', 'route', [2]],
    ])
    expect(data.waypoints).toEqual([
      { name: 'Dog Lake trailhead', lon: -119.3391, lat: 37.8773, ele: 2620, note: 'Parking & bear boxes' },
      { name: 'Lower Young Lake', lon: -119.338, lat: 37.934, ele: null, note: null },
    ])
  })

  it('measures distance, gain and the high point, and scores the track', () => {
    const [hikeIn, route] = parseGpx(GPX).tracks
    // About 3.95 miles up the trail; 430 m up and 30 m down.
    expect(hikeIn.stats.miles).toBeGreaterThan(3.9)
    expect(hikeIn.stats.miles).toBeLessThan(4.0)
    expect(hikeIn.stats).toMatchObject({ gainFt: 1411, lossFt: 98, highFt: 10007, lowFt: 8596 })
    expect(trackDifficulty(hikeIn.stats)).toMatchObject({ adjusted: true, label: 'Moderate' })
    expect(statsLine(hikeIn.stats)).toMatch(/^3\.9\d? mi · 1,411 ft gain · high point 10,007 ft$/)
    // A route drawn without elevations has a distance but no gain or score.
    expect(route.stats).toMatchObject({ gainFt: null, highFt: null })
    expect(trackDifficulty(route.stats)).toBeNull()
  })

  it('does not count GPS wobble as climbing', () => {
    const wobble: TrackPoint[] = Array.from({ length: 200 }, (_, i) => [-119.3 + i * 0.0001, 37.9, 3000 + (i % 2 ? 1.5 : -1.5)])
    expect(statsFor([wobble]).gainFt).toBe(0)
    const steady: TrackPoint[] = Array.from({ length: 101 }, (_, i) => [-119.3 + i * 0.0001, 37.9, 3000 + i])
    expect(statsFor([steady]).gainFt).toBe(Math.round(100 * 3.28084))
  })

  it('thins a very long recording but keeps its measured distance', () => {
    const pts = Array.from({ length: 20000 }, (_, i) => `<trkpt lat="${37.9 + i * 0.00001}" lon="-119.3"><ele>3000</ele></trkpt>`).join('')
    const [t] = parseGpx(`<gpx><trk><name>Long</name><trkseg>${pts}</trkseg></trk></gpx>`).tracks
    expect(t.lines[0].length).toBe(4000)
    expect(t.stats.miles).toBeCloseTo(13.82, 1)
    expect(cleanGpxData({ tracks: [t], waypoints: [] }).tracks[0].stats.miles).toBeCloseTo(13.82, 1)
  })

  it('says what is wrong with a file that cannot be used', () => {
    expect(() => parseGpx('not xml at all')).toThrow('That is not a GPX file.')
    expect(() => parseGpx('<gpx></gpx>')).toThrow('No tracks, routes or waypoints were found in that file.')
    expect(() => parseGpx('<kml><Placemark/></kml>')).toThrow('That is not a GPX file.')
  })

  it('checks track data sent from a browser before it is stored', () => {
    const good = parseGpx(GPX)
    expect(cleanGpxData(JSON.parse(JSON.stringify(good)))).toEqual(good)
    expect(() => cleanGpxData({ tracks: [{ name: 'x', kind: 'track', lines: [[[-119, 37, null], [500, 37, null]]] }], waypoints: [] })).toThrow('not on the map')
    expect(() => cleanGpxData({ tracks: 'nope' })).toThrow('could not be read')
    // Stats that do not fit the points are measured again rather than trusted.
    const lied = JSON.parse(JSON.stringify(good))
    lied.tracks[0].stats.miles = 900
    expect(cleanGpxData(lied).tracks[0].stats.miles).toBeLessThan(4)
  })

  it('finds the box around everything in a file', () => {
    const [w, s, e, n] = gpxBbox(parseGpx(GPX))!
    expect([w, s, e, n]).toEqual([-119.347, 37.8773, -119.338, 37.934])
  })
})

describe('map maths', () => {
  it('measures distance and pads a box by miles', () => {
    expect(distanceMeters([-119.3, 37.9], [-119.3, 38.9]) / 1609.344).toBeCloseTo(69.1, 0)
    const box: Bbox = [-119.35, 37.87, -119.33, 37.94]
    const size = bboxSizeMiles(padBbox(box, 3))
    expect(size.height).toBeCloseTo(bboxSizeMiles(box).height + 6, 0)
    expect(size.width).toBeCloseTo(bboxSizeMiles(box).width + 6, 0)
  })

  it('finds the tiles that cover a box', () => {
    expect(tileAt(-119.34, 37.935, 14)).toEqual({ z: 14, x: 2760, y: 6323 })
    const box: Bbox = [-119.36, 37.92, -119.33, 37.94]
    // Three tiles wide and two tall; one more on every side when padded.
    expect(tilesIn(box, 14)).toHaveLength(6)
    expect(tilesIn(box, 14)).toContainEqual({ z: 14, x: 2760, y: 6323 })
    expect(tilesIn(box, 14, 1)).toHaveLength(20)
    expect(tilesIn(box, 0)).toEqual([{ z: 0, x: 0, y: 0 }])
  })
})

describe('saving a map area for offline', () => {
  const trip: Bbox = padBbox([-119.35, 37.87, -119.33, 37.94], 3)

  it('plans every zoom for a trip-sized area, well inside the download limit', () => {
    const plan = planDownload(trip)
    expect(plan.mapTiles.filter((t) => t.z === 14).length).toBeGreaterThan(20)
    expect(new Set(plan.mapTiles.map((t) => t.z)).size).toBe(9)
    expect(plan.demTiles.every((t) => t.z <= 13)).toBe(true)
    expect(plan.fonts).toHaveLength(9)
    expect(planCount(plan)).toBeLessThan(600)
    expect(planProblem(plan)).toBeNull()
    expect(tilePath(plan.mapTiles[0])).toMatch(/^\/api\/map\/tiles\/6\/\d+\/\d+$/)
  })

  it('refuses an area too large for one download', () => {
    const plan = planDownload([-121, 36, -117.5, 39.5])
    expect(planCount(plan)).toBeGreaterThan(MAX_TILES_PER_DOWNLOAD)
    expect(planProblem(plan)).toMatch(/too large to save in one go/)
  })

  it('writes sizes in KB and MB', () => {
    expect(formatBytes(4_600)).toBe('5 KB')
    expect(formatBytes(8_340_000)).toBe('8.3 MB')
    expect(formatBytes(42_000_000)).toBe('42 MB')
    expect(formatBytes(2_661_000_000)).toBe('2.7 GB')
  })
})

describe('live location runs only in the foreground', () => {
  function rig() {
    const listeners: Record<string, (() => void)[]> = {}
    const on = (type: string, fn: () => void) => void (listeners[type] ??= []).push(fn)
    const off = (type: string, fn: () => void) => void (listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn))
    const fire = (type: string) => (listeners[type] ?? []).forEach((f) => f())
    const doc = { hidden: false, addEventListener: on, removeEventListener: off }
    const win = { addEventListener: on, removeEventListener: off }
    let next = 1
    let success: PositionCallback = () => {}
    let failure: PositionErrorCallback = () => {}
    const geo = {
      watchPosition: vi.fn((ok: PositionCallback, bad?: PositionErrorCallback | null, options?: PositionOptions) => {
        void options
        success = ok
        failure = bad ?? (() => {})
        return next++
      }),
      clearWatch: vi.fn(),
    }
    const states: GpsState[] = []
    const gps = new ForegroundGps(geo, doc, win, (s) => states.push(s))
    const fix = () => success({ coords: { longitude: -119.34, latitude: 37.93, accuracy: 8, heading: null }, timestamp: 1 } as GeolocationPosition)
    const deny = () => failure({ code: 1 } as GeolocationPositionError)
    return { gps, geo, doc, fire, states, fix, deny, listeners }
  }

  it('does nothing until it is turned on, then asks for a high-accuracy fix', () => {
    const { gps, geo, fix, states } = rig()
    expect(geo.watchPosition).not.toHaveBeenCalled()
    gps.start()
    expect(geo.watchPosition).toHaveBeenCalledTimes(1)
    expect(geo.watchPosition.mock.calls[0][2]).toMatchObject({ enableHighAccuracy: true })
    fix()
    expect(states.at(-1)).toMatchObject({ status: 'on', fix: { lon: -119.34, lat: 37.93, accuracyM: 8 } })
  })

  it('stops the moment the page is hidden and resumes when it is shown again', () => {
    const { gps, geo, doc, fire } = rig()
    gps.start()
    doc.hidden = true
    fire('visibilitychange')
    expect(geo.clearWatch).toHaveBeenCalledWith(1)
    expect(gps.watching).toBe(false)
    // Still hidden: nothing restarts it.
    fire('pageshow')
    expect(geo.watchPosition).toHaveBeenCalledTimes(1)
    doc.hidden = false
    fire('visibilitychange')
    expect(geo.watchPosition).toHaveBeenCalledTimes(2)
    expect(gps.watching).toBe(true)
    fire('pagehide')
    expect(geo.clearWatch).toHaveBeenCalledWith(2)
    expect(gps.watching).toBe(false)
  })

  it('does not start while hidden, and never restarts once turned off or left', () => {
    const { gps, geo, doc, fire, listeners } = rig()
    doc.hidden = true
    gps.start()
    expect(geo.watchPosition).not.toHaveBeenCalled()
    doc.hidden = false
    fire('visibilitychange')
    expect(geo.watchPosition).toHaveBeenCalledTimes(1)
    gps.stop()
    expect(geo.clearWatch).toHaveBeenCalledWith(1)
    fire('visibilitychange')
    fire('pageshow')
    expect(geo.watchPosition).toHaveBeenCalledTimes(1)
    gps.start()
    gps.destroy()
    expect(gps.watching).toBe(false)
    expect(Object.values(listeners).flat()).toHaveLength(0)
  })

  it('stops for good when location is refused, and says how to fix it', () => {
    const { gps, geo, deny, fire, states } = rig()
    gps.start()
    deny()
    expect(states.at(-1)).toMatchObject({ status: 'denied', message: expect.stringContaining('Allow it in your browser or phone settings') })
    expect(geo.clearWatch).toHaveBeenCalledWith(1)
    fire('visibilitychange')
    expect(geo.watchPosition).toHaveBeenCalledTimes(1)
  })

  it('reports a device with no location support', () => {
    const states: GpsState[] = []
    const none = { hidden: false, addEventListener: () => {}, removeEventListener: () => {} }
    new ForegroundGps(undefined, none, none, (s) => states.push(s)).start()
    expect(states.at(-1)?.status).toBe('unavailable')
  })
})

describe('planning layers on the admin map', () => {
  it('asks a server-drawn layer for tiles, recolored where we choose the color', async () => {
    const { MAP_LAYERS, exportTileUrl } = await import('@/lib/map-layers')
    const older = MAP_LAYERS.find((l) => l.id === 'burn-severity')
    const snow = MAP_LAYERS.find((l) => l.id === 'snow')
    if (older?.kind !== 'dynamic' || snow?.kind !== 'dynamic') throw new Error('layers missing')
    const url = exportTileUrl(older)
    expect(url).toContain('/EDW_MTBS_01/MapServer/export?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512')
    // Orange (249, 115, 22), not the server's green.
    expect(decodeURIComponent(url)).toContain('"color":[249,115,22,255]')
    expect(url).not.toContain('layers=show')
    expect(exportTileUrl(snow)).toMatch(/layers=show:0$/)
  })

  it('asks a shape layer for what is on screen, simplified for the zoom', async () => {
    const { MAP_LAYERS, featureQueryUrl } = await import('@/lib/map-layers')
    const burns = MAP_LAYERS.find((l) => l.id === 'recent-burns')
    if (burns?.kind !== 'feature') throw new Error('layer missing')
    const far = new URL(featureQueryUrl(burns, [-121, 36, -117, 39], 7))
    const near = new URL(featureQueryUrl(burns, [-119.5, 37.8, -119.2, 38], 13))
    expect(far.pathname).toMatch(/FeatureServer\/0\/query$/)
    expect(far.searchParams.get('f')).toBe('geojson')
    expect(far.searchParams.get('geometry')).toBe('-121.0000,36.0000,-117.0000,39.0000')
    expect(far.searchParams.get('where')).toMatch(/^YEAR_ >= \d{4}$/)
    expect(Number(far.searchParams.get('maxAllowableOffset'))).toBeGreaterThan(Number(near.searchParams.get('maxAllowableOffset')) * 50)
  })

  it('keeps every layer the Sites map had, with the three fire layers in distinct colors', async () => {
    const { MAP_LAYERS, swatch } = await import('@/lib/map-layers')
    expect(MAP_LAYERS.map((l) => l.id)).toEqual(['active-fires', 'recent-burns', 'burn-severity', 'smoke', 'snow', 'wilderness', 'forests', 'parks', 'trails', 'water'])
    const fire = MAP_LAYERS.slice(0, 3).map((l) => swatch(l)?.fill)
    expect(new Set(fire).size).toBe(3)
    expect(MAP_LAYERS.filter((l) => l.defaultOn).map((l) => l.id)).toEqual(['active-fires', 'recent-burns'])
  })
})
