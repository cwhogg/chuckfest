import { describe, expect, it } from 'vitest'
import { statsFor, type GpxData, type TrackPoint } from '@/lib/gpx'
import { previewsByYear, tracksPreview } from '@/lib/track-preview'

/** A straight track of `points` points heading east from (lon, lat). */
function line(lon: number, lat: number, points: number): TrackPoint[] {
  return Array.from({ length: points }, (_, i) => [lon + i * 0.0001234567, lat, 2000 + i])
}

function file(name: string, lines: TrackPoint[][], waypoints: GpxData['waypoints'] = []): GpxData {
  return { tracks: [{ name, kind: 'track', lines, stats: statsFor(lines) }], waypoints }
}

describe('the small map of a trip', () => {
  it('shows the tracks labelled with that trip’s year, and no others', () => {
    const maps = previewsByYear([
      { year: 2025, data: file('Green Creek TH to East Lake', [line(-119.3, 38.1, 50)]) },
      { year: 2025, data: file('Return Lake loop', [line(-119.31, 38.12, 50)]) },
      { year: 2024, data: file('Cottonwood Lakes', [line(-118.2, 36.45, 50)]) },
      { year: null, data: file('Not labelled yet', [line(-120, 39, 50)]) },
    ])
    expect([...maps.keys()].sort()).toEqual([2024, 2025])
    expect(maps.get(2025)!.tracks.map((t) => t.name)).toEqual(['Green Creek TH to East Lake', 'Return Lake loop'])
    expect(maps.get(2024)!.tracks.map((t) => t.name)).toEqual(['Cottonwood Lakes'])
    // Framed on its own tracks: 2024's map does not reach up to 2025's.
    const [, south, , north] = maps.get(2024)!.bbox
    expect(south).toBeCloseTo(36.45)
    expect(north).toBeCloseTo(36.45)
  })

  it('keeps each track’s distance and climb as recorded, while drawing it with fewer points', () => {
    const long = line(-119.3, 38.1, 4000)
    const data = file('Mt. Conness', [long])
    const preview = tracksPreview([{ data }])!
    const drawn = preview.tracks[0].lines[0]
    expect(drawn).toHaveLength(350)
    expect(preview.tracks[0].miles).toBe(data.tracks[0].stats.miles)
    expect(preview.tracks[0].gainFt).toBe(data.tracks[0].stats.gainFt)
    // The ends stay where they were, to about a metre.
    expect(drawn[0][0]).toBeCloseTo(long[0][0], 5)
    expect(drawn.at(-1)![0]).toBeCloseTo(long.at(-1)![0], 5)
    expect(drawn[0]).toHaveLength(2)
    // The frame covers the whole recording, not only the points kept.
    expect(preview.bbox[2]).toBeCloseTo(long.at(-1)![0], 6)
  })

  it('gives every piece of a track its share of the points, and never loses a short piece', () => {
    const preview = tracksPreview([{ data: file('Out and back', [line(-119.3, 38.1, 3000), line(-119.2, 38.1, 1000), line(-119.1, 38.1, 3)]) }])!
    expect(preview.tracks[0].lines.map((l) => l.length)).toEqual([262, 87, 2])
  })

  it('leaves short tracks alone, and carries the waypoints', () => {
    const preview = tracksPreview([{ data: file('Cliff TH to Cliff Lake', [line(-119.1, 37.2, 120)], [{ name: 'Camp', lon: -119.0912345678, lat: 37.2, ele: null, note: null }]) }])!
    expect(preview.tracks[0].lines[0]).toHaveLength(120)
    expect(preview.waypoints).toEqual([{ name: 'Camp', lon: -119.09123, lat: 37.2 }])
  })

  it('is not shown for a year whose files hold only waypoints', () => {
    const maps = previewsByYear([{ year: 2019, data: { tracks: [], waypoints: [{ name: 'Camp', lon: -119, lat: 37, ele: null, note: null }] } }])
    expect(maps.has(2019)).toBe(false)
  })
})
