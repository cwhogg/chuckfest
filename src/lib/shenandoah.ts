/**
 * The Shenandoah hiking difficulty score, as the group keeps it in its trip spreadsheet,
 * with the group's altitude adjustment:
 *
 *   base  = sqrt(2 × miles × gain in feet)
 *   score = base × (1.1 + 0.05 per 1,000 ft above 8,000 ft), or base × 1 below 8,000 ft
 *
 * `elevationFt` is the camp elevation for a hike in, or the high point for a day hike.
 */

export type DifficultyTier = 'easy' | 'moderate' | 'hard' | 'extreme'

export type Difficulty = {
  score: number
  tier: DifficultyTier
  label: string
  /** False when no elevation was given, so the score has no altitude adjustment. */
  adjusted: boolean
  multiplier: number
}

const HIGH_ALTITUDE_FT = 8000

export function altitudeMultiplier(elevationFt: number | null | undefined): number {
  if (elevationFt == null || elevationFt < HIGH_ALTITUDE_FT) return 1
  return 1.1 + ((elevationFt - HIGH_ALTITUDE_FT) / 1000) * 0.05
}

export const TIERS: { tier: DifficultyTier; label: string; from: number; range: string }[] = [
  { tier: 'easy', label: 'Easy', from: 0, range: 'under 100' },
  { tier: 'moderate', label: 'Moderate', from: 100, range: '100 to 175' },
  { tier: 'hard', label: 'Hard', from: 176, range: '176 to 224' },
  { tier: 'extreme', label: 'Yeah, right!', from: 225, range: '225 and up' },
]

export function tierFor(score: number) {
  return [...TIERS].reverse().find((t) => score >= t.from) ?? TIERS[0]
}

/** Null when the miles or the gain are missing, since there is nothing to score. */
export function difficulty(miles: number | null | undefined, gainFt: number | null | undefined, elevationFt?: number | null): Difficulty | null {
  if (miles == null || gainFt == null || !(miles > 0) || gainFt < 0) return null
  const multiplier = altitudeMultiplier(elevationFt)
  const score = Math.round(Math.sqrt(2 * miles * gainFt) * multiplier)
  const { tier, label } = tierFor(score)
  return { score, tier, label, adjusted: elevationFt != null, multiplier }
}

/**
 * Difficulty of the hike in to a site. Uses the camp elevation, or the high point when the
 * camp elevation has not been entered (for most sites they are the same lake).
 */
export function siteDifficulty(site: { distanceMiles: number | null; elevationGainFt: number | null; campElevationFt: number | null; peakElevationFt: number | null }) {
  return difficulty(site.distanceMiles, site.elevationGainFt, site.campElevationFt ?? site.peakElevationFt)
}
