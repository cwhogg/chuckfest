import Link from 'next/link'
import { ArrowRight, CalendarCheck, Mountain, Ticket, Users } from 'lucide-react'
import { requireMember } from '@/server/session'
import { getActiveTrip, getAttendance, getBackups } from '@/server/trips'
import { getSite } from '@/server/sites'
import { getPermitPlan } from '@/server/permits'
import { getDatePrompt, getTodos } from '@/server/dashboard'
import { DatePrompt } from './date-prompt'
import { PushPrompt } from '@/components/push/push-prompt'
import { pushKeys } from '@/server/push'
import { AttendancePicker } from './trip/attendance-picker'
import { AttendanceBoard } from '@/components/attendance-board'
import { StageTracker } from '@/components/stage-tracker'
import { ButtonLink, Card, Empty } from '@/components/ui'
import { rangeLabel } from '@/lib/dates'

const ANSWERS = { in: "you're in", maybe: 'maybe', out: "you're out" } as const

export default async function HomePage() {
  const member = await requireMember()
  const trip = await getActiveTrip()

  if (!trip) {
    return (
      <div className="space-y-4">
        <h1 className="text-3xl font-semibold">Hi, {member.name.split(' ')[0]}</h1>
        <Empty>
          No trip is being planned yet.
          {member.role === 'admin' && (
            <>
              {' '}
              <Link href="/admin" className="font-semibold text-lake">
                Start the next trip
              </Link>
            </>
          )}
        </Empty>
      </div>
    )
  }

  const [prompt, allTodos, site, backups, plan, people] = await Promise.all([
    getDatePrompt(trip, member.id),
    getTodos(trip, member.id),
    trip.siteId ? getSite(trip.siteId) : null,
    getBackups(trip.id),
    getPermitPlan(trip.id),
    getAttendance(trip.id),
  ])
  // While this member still has dates to pick, that is the page: the picker leads and everything else waits below.
  const pickingDates = prompt && !prompt.done
  const todos = pickingDates ? allTodos.filter((t) => t.key !== 'dates') : allTodos
  const myAnswer = people.find((p) => p.id === member.id)?.status ?? null

  return (
    <div className="space-y-5">
      {/* The greeting and "Are you going?" share a line on a wide screen and stack tightly on a phone,
          so the date question below still starts on the first screen. */}
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.12em] text-muted">Chuckfest {trip.year}</p>
          <h1 className="mt-0.5 text-2xl font-semibold sm:mt-1 sm:text-3xl">Hi, {member.name.split(' ')[0]}</h1>
        </div>
        <AttendancePicker current={myAnswer} compact />
      </div>

      <PushPrompt publicKey={pushKeys().publicKey} />

      {pickingDates && <DatePrompt prompt={prompt} />}

      {prompt?.done && (
        <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-xl bg-pine-soft px-4 py-3 text-sm text-pine">
          <span>
            <span className="font-semibold">Your dates are in.</span> You answered all {prompt.total} options
            {prompt.top ? `; ${rangeLabel(prompt.top)} is leading so far` : ''}.
          </span>
          <Link href="/dates" className="font-semibold underline underline-offset-4">
            See or change your answers
          </Link>
        </p>
      )}

      <Card>
        <StageTracker stage={trip.stage} />
      </Card>

      <section aria-labelledby="todo-heading" className={pickingDates && !todos.length ? 'hidden' : undefined}>
        <h2 id="todo-heading" className="mb-2 text-lg font-semibold">
          {pickingDates ? 'Also on your list' : 'Your to-do'}
        </h2>
        {todos.length ? (
          <ul className="space-y-2">
            {todos.map((t) => (
              <li key={t.key}>
                <Link
                  href={t.href}
                  className="flex items-center justify-between gap-3 rounded-xl border-2 border-gold bg-gold-soft/50 px-4 py-3 font-semibold text-ink"
                >
                  <span>
                    {t.label}
                    {t.due && <span className="block text-sm font-normal text-muted">by {t.due}</span>}
                  </span>
                  <ArrowRight size={18} className="shrink-0 text-bark" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl bg-pine-soft px-4 py-3 text-sm font-semibold text-pine">You&apos;re all caught up.</p>
        )}
      </section>

      <section aria-labelledby="going-heading">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="going-heading" className="flex items-center gap-2 text-lg font-semibold">
            <Users size={18} /> Who&apos;s going
          </h2>
          {myAnswer ? (
            <p className="text-sm text-muted">You said {ANSWERS[myAnswer]}.</p>
          ) : (
            <a href="#going-question" className="text-sm font-semibold text-lake">
              Say whether you&apos;re going
            </a>
          )}
        </div>
        <AttendanceBoard people={people} />
      </section>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <CalendarCheck size={18} /> Dates
          </h3>
          <p className="mt-1 text-lg font-semibold text-ink">
            {trip.startDate && trip.endDate ? rangeLabel({ startDate: trip.startDate, endDate: trip.endDate }) : 'Not set yet'}
          </p>
          <Link href="/dates" className="mt-2 inline-block text-sm font-semibold text-lake">
            {trip.startDate ? 'See the poll' : 'Go to the date poll'}
          </Link>
        </Card>

        <Card>
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <Mountain size={18} /> Destination
          </h3>
          {site ? (
            <>
              <Link href={`/sites/${site.id}`} className="mt-1 block text-lg font-semibold text-ink">
                {site.name}
              </Link>
              {backups.length > 0 && <p className="text-sm text-muted">Backups: {backups.map((b) => b.site.name).join(', ')}</p>}
            </>
          ) : (
            <p className="mt-1 text-lg font-semibold text-ink">Not chosen yet</p>
          )}
          <Link href="/sites" className="mt-2 inline-block text-sm font-semibold text-lake">
            Browse sites
          </Link>
        </Card>

        <Card>
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <Ticket size={18} /> Permits
          </h3>
          <p className="mt-1 text-lg font-semibold text-ink">
            {plan.secured ? 'Secured' : plan.windows.length ? `${plan.windows.length} window${plan.windows.length > 1 ? 's' : ''} planned` : 'No plan yet'}
          </p>
          <Link href="/permits" className="mt-2 inline-block text-sm font-semibold text-lake">
            Permit plan
          </Link>
        </Card>

      </div>

      {member.role === 'admin' && (
        <ButtonLink href="/admin" variant="secondary" className="w-full sm:w-auto">
          Open admin tools
        </ButtonLink>
      )}
    </div>
  )
}
