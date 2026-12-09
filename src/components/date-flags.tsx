import { Info, TriangleAlert } from 'lucide-react'
import { rangeLabel } from '@/lib/dates'

type Flag = { startDate: string; endDate: string; note: string | null }

const list = (flags: Flag[]) => flags.map((b) => `${rangeLabel(b)}${b.note ? ` (${b.note})` : ''}`).join('; ')

/**
 * What a trip window runs into: dates the group avoids (a warning) and dates worth knowing
 * about that are not blockers (a quieter note). Renders nothing when there are neither.
 */
export function DateFlags({ conflicts = [], notes = [] }: { conflicts?: Flag[]; notes?: Flag[] }) {
  if (!conflicts.length && !notes.length) return null
  return (
    <div className="mb-2 space-y-1.5">
      {conflicts.length > 0 && (
        <p className="flex items-start gap-2 rounded-md bg-ember-soft px-2.5 py-1.5 text-sm font-semibold text-ember">
          <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>Overlaps a date to avoid: {list(conflicts)}</span>
        </p>
      )}
      {notes.length > 0 && (
        <p className="flex items-start gap-2 rounded-md bg-gold-soft px-2.5 py-1.5 text-sm text-bark">
          <Info size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>Heads up, not a blocker: {list(notes)}</span>
        </p>
      )}
    </div>
  )
}
