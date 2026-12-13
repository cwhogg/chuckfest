import { unionBbox, type Bbox } from './geo'
import { gpxBbox, type GpxData } from './gpx'

/**
 * A trip's tracks, cut down for a small map: a few hundred points a track is plenty at that
 * size, and a page showing every year would otherwise carry every recorded point.
 */
export type PreviewTrack = { name: string; miles: number; gainFt: number | null; lines: [lon: number, lat: number][][] }
export type TracksPreview = { tracks: PreviewTrack[]; waypoints: { name: string; lon: number; lat: number }[]; bbox: Bbox }

const POINTS_PER_TRACK = 350
const MAX_WAYPOINTS = 40

const round = (n: number) => Number(n.toFixed(5))

/** Evenly spaced points along a line, always with its first and last. */
function sample<T>(line: T[], max: number): T[] {
  if (line.length <= max) return line
  const step = (line.length - 1) / (max - 1)
  return Array.from({ length: max }, (_, i) => line[Math.round(i * step)])
}

/** The preview for one trip's track files. Null when they hold no tracks to draw. */
export function tracksPreview(files: { data: GpxData }[], pointsPerTrack = POINTS_PER_TRACK): TracksPreview | null {
  const bbox = unionBbox(files.map((f) => gpxBbox(f.data)))
  const tracks = files.flatMap((f) =>
    f.data.tracks.map((track) => {
      const total = track.lines.reduce((n, line) => n + line.length, 0)
      return {
        name: track.name,
        miles: track.stats.miles,
        gainFt: track.stats.gainFt,
        // Each piece of the track gets its share of the points, and never fewer than its two ends.
        lines: track.lines
          .filter((line) => line.length > 1)
          .map((line) => sample(line, Math.max(2, Math.round((pointsPerTrack * line.length) / Math.max(total, 1)))).map(([lon, lat]): [number, number] => [round(lon), round(lat)])),
      }
    }),
  )
  if (!bbox || !tracks.some((t) => t.lines.length)) return null
  const waypoints = files.flatMap((f) => f.data.waypoints.map((w) => ({ name: w.name, lon: round(w.lon), lat: round(w.lat) }))).slice(0, MAX_WAYPOINTS)
  return { tracks, waypoints, bbox }
}

/** Previews for every year that has labelled tracks: the tracks of a trip are the files labelled with its year. */
export function previewsByYear(files: { year: number | null; data: GpxData }[]): Map<number, TracksPreview> {
  const byYear = new Map<number, { data: GpxData }[]>()
  for (const file of files) {
    if (file.year == null) continue
    byYear.set(file.year, [...(byYear.get(file.year) ?? []), file])
  }
  const previews = new Map<number, TracksPreview>()
  for (const [year, group] of byYear) {
    const preview = tracksPreview(group)
    if (preview) previews.set(year, preview)
  }
  return previews
}
