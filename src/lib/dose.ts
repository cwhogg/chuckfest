/**
 * Dose maths for the trip's Dose page. TPE is "total psilocybin equivalent": the psilocybin in
 * a product plus its psilocin, converted by the ratio of their molecular weights.
 */

export const PSILOCIN_TO_PSILOCYBIN = 1.39

export type Strength = { psilocybinMg: number; psilocinMg: number }

/** TPE in mg for one unit (one gram, one gummy) of a product. */
export function tpePerUnit({ psilocybinMg, psilocinMg }: Strength): number {
  return psilocybinMg + psilocinMg * PSILOCIN_TO_PSILOCYBIN
}

export function tpeFor(amount: number, strength: Strength): number {
  return amount * tpePerUnit(strength)
}

/** Snap an amount to the product's step (0.1 g, half a gummy), without floating-point dust. */
export function roundToStep(amount: number, step: number): number {
  if (!(step > 0)) return amount
  return Number((Math.round(amount / step) * step).toFixed(6))
}

/** The amount, on the product's step, that comes closest to a target TPE. */
export function amountForTpe(targetMg: number, strength: Strength, step: number): number {
  const per = tpePerUnit(strength)
  if (!(per > 0) || !(targetMg > 0)) return 0
  return roundToStep(targetMg / per, step)
}

export type DoseLevel = 'low' | 'medium' | 'high' | 'heroic'

/**
 * The badge next to a TPE. The group's legend has overlapping ranges (30 mg is both Medium
 * and High) and gaps, so the badge uses one cut-off for each level.
 */
export const LEVELS: { level: DoseLevel; label: string; from: number; range: string }[] = [
  { level: 'low', label: 'Low', from: 0, range: 'under 20 mg' },
  { level: 'medium', label: 'Medium', from: 20, range: '20 to 29 mg' },
  { level: 'high', label: 'High', from: 30, range: '30 to 49 mg' },
  { level: 'heroic', label: 'Heroic', from: 50, range: '50 mg and up' },
]

export function levelFor(tpeMg: number) {
  return [...LEVELS].reverse().find((l) => tpeMg >= l.from) ?? LEVELS[0]
}

/** The group's own reference guide, as written in its planning sheet. */
export const LEGEND: { name: string; range: string; note: string }[] = [
  { name: 'Low', range: '10 mg', note: 'Light, introductory' },
  { name: 'Medium', range: '20 to 30 mg', note: 'Moderate trip' },
  { name: 'Eighth of raw', range: '35 mg', note: 'The benchmark: a traditional 3.5 g dried' },
  { name: 'High', range: '30 to 40 mg', note: 'Some say 35 to 50 mg' },
  { name: 'Heroic', range: '50 mg and up', note: 'Very strong' },
]

/** "2.5 g", "11 gummies", "1 gummy". */
export function formatAmount(amount: number, unit: string): string {
  const n = Number(amount.toFixed(2))
  return `${n} ${n === 1 ? singular(unit) : unit}`
}

/** "gummies" → "gummy", "chips" → "chip"; "g" stays "g". */
export function singular(unit: string): string {
  if (unit.length <= 2) return unit
  if (/ies$/i.test(unit)) return unit.replace(/ies$/i, 'y')
  if (/s$/i.test(unit) && !/ss$/i.test(unit)) return unit.slice(0, -1)
  return unit
}

export const formatTpe = (mg: number) => `${Number(mg.toFixed(1))} mg`
