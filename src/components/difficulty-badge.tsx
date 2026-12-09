import type { Difficulty, DifficultyTier } from '@/lib/shenandoah'
import { cn } from './ui'

// Green, orange, red and black, as in the group's spreadsheet. Each passes AA contrast with its text.
const TONES: Record<DifficultyTier, string> = {
  easy: 'bg-[#1f7a43] text-white',
  moderate: 'bg-[#f08c1a] text-[#231400]',
  hard: 'bg-[#c62f24] text-white',
  extreme: 'bg-[#111] text-white',
}

/** "153 · Moderate", colored by tier. `scoreless` shows the tier name only, for a key. */
export function DifficultyBadge({ value, className, scoreless }: { value: Difficulty; className?: string; scoreless?: boolean }) {
  if (scoreless) return <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', TONES[value.tier], className)}>{value.label}</span>
  return (
    <span
      className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums', TONES[value.tier], className)}
      title={value.adjusted ? `Shenandoah score ${value.score}, adjusted for altitude (×${value.multiplier.toFixed(2)})` : `Shenandoah score ${value.score}, not adjusted for altitude`}
    >
      <span className="sr-only">Difficulty </span>
      {value.score} · {value.label}
      {!value.adjusted && <span className="font-normal opacity-80">(no altitude)</span>}
    </span>
  )
}
