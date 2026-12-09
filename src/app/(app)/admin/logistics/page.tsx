import { requireAdmin } from '@/server/session'
import { getActiveTrip } from '@/server/trips'
import Link from 'next/link'
import { Button, Card, Empty, Field, inputClass } from '@/components/ui'
import { ActionForm } from '@/components/action-form'
import { saveLogistics } from '../actions'

export const metadata = { title: 'Admin · Logistics' }

const FIELDS = [
  ['trailhead', 'Trailhead', 'e.g. Agnew Meadows, Reds Meadow Rd'],
  ['parking', 'Parking', 'Where to park and any fees'],
  ['shuttle', 'Shuttle', 'Shuttle times, if required'],
  ['nightBefore', 'Night before', 'Campground or motel'],
  ['permitPickup', 'Permit pickup', 'Ranger station and hours'],
  ['meetTime', 'Meet time', 'e.g. Wed 7:30am at the trailhead'],
] as const

export default async function AdminLogisticsPage() {
  await requireAdmin()
  const trip = await getActiveTrip()
  if (!trip) return <Empty>Start a trip first.</Empty>

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <h2 className="text-lg font-semibold">Trip logistics</h2>
        <p className="text-sm text-muted">Shown to everyone on the Trip page.</p>
        <ActionForm action={saveLogistics} className="mt-3 space-y-3">
          {FIELDS.map(([key, label, placeholder]) => (
            <Field key={key} label={label}>
              <input name={key} defaultValue={trip.logistics[key] ?? ''} placeholder={placeholder} className={inputClass} />
            </Field>
          ))}
          <Field label="Notes">
            <textarea name="notes" rows={3} defaultValue={trip.logistics.notes ?? ''} className={`${inputClass} h-auto py-2`} />
          </Field>
          <Button type="submit" size="sm">
            Save logistics
          </Button>
        </ActionForm>
      </Card>

      <Card>
        <h2 className="text-lg font-semibold">Gear, food and dose</h2>
        <p className="text-sm text-muted">
          These are set up where everyone uses them, on the Trip pages. As an admin you see the extra controls there: targets and categories, the dose
          products, and editing on behalf of a member.
        </p>
        <ul className="mt-3 space-y-1 text-sm font-semibold">
          <li>
            <Link href="/trip/gear" className="text-lake">
              Shared gear
            </Link>
          </li>
          <li>
            <Link href="/trip/food" className="text-lake">
              Shared food
            </Link>
          </li>
          <li>
            <Link href="/trip/dose" className="text-lake">
              Dose
            </Link>
          </li>
        </ul>
      </Card>
    </div>
  )
}
