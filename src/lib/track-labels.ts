/** Which Chuckfest a shared track file is from: the year, and where it was. */
export type TrackLabel = { year: number | null; location: string | null }
export type TrackYear = { year: number; location: string | null }

export const FIRST_YEAR = 1990

/** Tidy a label that arrived from a browser. A year outside any plausible Chuckfest is dropped. */
export function cleanTrackLabel(label: Partial<TrackLabel> | null | undefined): TrackLabel {
  const year = Number(label?.year)
  const location = String(label?.location ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
  return { year: Number.isInteger(year) && year >= FIRST_YEAR && year <= 2100 ? year : null, location: location || null }
}

/** "2019 · Young Lakes, Yosemite", "2019", "Young Lakes", or null when nothing is known. */
export function trackLabel(label: Partial<TrackLabel>): string | null {
  return [label.year, label.location].filter(Boolean).join(' · ') || null
}
