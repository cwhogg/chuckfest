import { levelFor, type DoseLevel } from '@/lib/dose'
import { cn } from '@/components/ui'

const TONES: Record<DoseLevel, string> = {
  low: 'bg-lake-soft text-lake',
  medium: 'bg-pine-soft text-pine',
  high: 'bg-gold-soft text-bark',
  heroic: 'bg-ember text-card',
}

export function LevelBadge({ tpeMg, className }: { tpeMg: number; className?: string }) {
  const { level, label } = levelFor(tpeMg)
  return <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', TONES[level], className)}>{label}</span>
}
