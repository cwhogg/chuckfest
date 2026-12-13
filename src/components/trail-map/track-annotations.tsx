'use client'

import { useState } from 'react'
import type * as maplibregl from 'maplibre-gl'
import { cn, inputClass } from '@/components/ui'
import type { GpxData } from '@/lib/gpx'
import { FIRST_YEAR, trackLabel, type TrackLabel, type TrackYear } from '@/lib/track-labels'

/**
 * Saying which Chuckfest a track is from, on the map itself: from far out a tag sits where each
 * trip was ("2019 · Young Lakes"); close in, the same words run along the track.
 */

/** Add the two label layers. Call once the map's style has loaded; the track lines live in the `tracks` source. */
export function addTrackLabelLayers(m: maplibregl.Map) {
  m.addSource('track-tags', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  m.addLayer({
    id: 'track-label',
    type: 'symbol',
    source: 'tracks',
    minzoom: 11,
    filter: ['!=', ['get', 'label'], ''],
    layout: { 'symbol-placement': 'line', 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'symbol-spacing': 320, 'text-offset': [0, 1.1], 'text-max-angle': 40 },
    paint: { 'text-color': ['get', 'color'], 'text-halo-color': '#fbfaf4', 'text-halo-width': 2 },
  })
  m.addLayer({
    id: 'track-tag',
    type: 'symbol',
    source: 'track-tags',
    maxzoom: 11,
    layout: {
      'text-field': ['get', 'label'],
      'text-font': ['Noto Sans Bold'],
      'text-size': 12.5,
      'text-anchor': 'bottom',
      'text-offset': [0, -0.6],
      'text-max-width': 9,
      // Newer trips win when two tags would overlap; the rest appear on zooming in.
      'symbol-sort-key': ['-', 0, ['get', 'year']],
    },
    paint: { 'text-color': '#14231b', 'text-halo-color': '#fbfaf4', 'text-halo-width': 2 },
  })
}

type Labelled = { year?: number | null; location?: string | null; data: GpxData }

/** One tag per file that has a label, at the start of its first track (the trailhead). */
export function trackTagFeatures(files: Labelled[]): GeoJSON.Feature[] {
  return files.flatMap((file) => {
    const label = trackLabel(file)
    const start = file.data.tracks[0]?.lines[0]?.[0]
    if (!label || !start) return []
    return [{ type: 'Feature' as const, properties: { label, year: file.year ?? 0 }, geometry: { type: 'Point' as const, coordinates: [start[0], start[1]] } }]
  })
}

/** Choosing the year and place for a track file: a year from the trips on record (or any other), and where it was. */
export function TrackLabelForm({
  years,
  initial,
  title,
  saveLabel,
  busy,
  onSave,
  onCancel,
}: {
  years: TrackYear[]
  initial: Partial<TrackLabel>
  title: string
  saveLabel: string
  busy?: boolean
  onSave: (label: TrackLabel) => void
  onCancel: () => void
}) {
  const known = (y: number | null | undefined) => years.find((t) => t.year === y)
  const [year, setYear] = useState<string>(initial.year ? String(initial.year) : '')
  const [other, setOther] = useState(() => Boolean(initial.year && !known(initial.year)))
  const [location, setLocation] = useState(initial.location ?? '')
  const [problem, setProblem] = useState<string | null>(null)

  const pickYear = (value: string) => {
    if (value === 'other') {
      setOther(true)
      setYear('')
      return
    }
    setOther(false)
    setYear(value)
    // Fill in where that year's Chuckfest was, unless something has been typed already.
    const place = known(Number(value))?.location
    if (place && (!location.trim() || years.some((t) => t.location === location))) setLocation(place)
  }

  const save = () => {
    const y = Number(year)
    if (!Number.isInteger(y) || y < FIRST_YEAR || y > 2100) return setProblem('Choose the year these tracks are from.')
    if (!location.trim()) return setProblem('Say where it was, for example "Young Lakes, Yosemite".')
    setProblem(null)
    onSave({ year: y, location: location.trim() })
  }

  return (
    <div className="rounded-lg border border-gold bg-gold-soft/50 p-3">
      <p className="text-sm font-semibold">{title}</p>
      <p className="text-xs text-muted">Everyone sees this beside the track, on the map and in the list.</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-[9.5rem_1fr]">
        <label className="text-sm">
          <span className="font-semibold">Year</span>
          {other ? (
            <input type="number" inputMode="numeric" min={FIRST_YEAR} max={2100} value={year} onChange={(e) => setYear(e.target.value)} placeholder="e.g. 2012" className={cn(inputClass, 'mt-1 h-10')} />
          ) : (
            <select value={year} onChange={(e) => pickYear(e.target.value)} className={cn(inputClass, 'mt-1 h-10')}>
              <option value="">Choose…</option>
              {years.map((t) => (
                <option key={t.year} value={t.year}>
                  {t.year}
                  {t.location ? ` · ${t.location}` : ''}
                </option>
              ))}
              <option value="other">Another year…</option>
            </select>
          )}
        </label>
        <label className="text-sm">
          <span className="font-semibold">Where it was</span>
          <input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={80} placeholder="e.g. Young Lakes, Yosemite" className={cn(inputClass, 'mt-1 h-10')} />
        </label>
      </div>
      {other && (
        <button type="button" onClick={() => setOther(false)} className="mt-1 text-xs font-semibold text-lake underline">
          Pick from the list instead
        </button>
      )}
      {problem && <p className="mt-2 text-sm text-ember">{problem}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={save} disabled={busy} className="h-10 rounded-lg bg-pine px-3 text-sm font-semibold text-card disabled:opacity-50">
          {saveLabel}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className="h-10 rounded-lg border border-line bg-card px-3 text-sm font-semibold text-ink">
          Cancel
        </button>
      </div>
    </div>
  )
}
