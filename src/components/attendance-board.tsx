import { Badge, Card } from './ui'

type Person = { id: string; name: string; status: 'in' | 'maybe' | 'out' | null }

const GROUPS = [
  ['in', 'In', 'pine'],
  ['maybe', 'Maybe', 'gold'],
  ['out', 'Out', 'ember'],
  [null, 'No answer', 'quiet'],
] as const

/** Who is going on the trip: everyone, by their answer. Shown on Home and on Trip. */
export function AttendanceBoard({ people }: { people: Person[] }) {
  return (
    <div className="grid gap-2 text-sm sm:grid-cols-4">
      {GROUPS.map(([status, label, tone]) => {
        const group = people.filter((p) => p.status === status)
        return (
          <Card key={label} className="p-3">
            <p className="mb-1 flex items-center justify-between font-semibold">
              {label} <Badge tone={tone}>{group.length}</Badge>
            </p>
            <p className="text-muted">{group.map((p) => p.name).join(', ') || '—'}</p>
          </Card>
        )
      })}
    </div>
  )
}
