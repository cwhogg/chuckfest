import Link from 'next/link'
import { requireMember } from '@/server/session'
import { getActiveTrip } from '@/server/trips'
import { cn } from '@/components/ui'
import { shortDate } from '@/lib/dates'
import { Tracker } from '@/components/tracker'
import { Landing, goldButton } from '../login/landing'

export const metadata = { title: { absolute: 'Chuckfest' } }

/**
 * Where the invitation email sends a member: the landing page, already signed in, with one
 * button that takes them to their Home. Without it, someone who arrives by email would go
 * straight to a form and never see what Chuckfest is.
 */
export default async function HelloPage() {
  const member = await requireMember()
  const trip = await getActiveTrip()
  const first = member.name.split(' ')[0]
  const what = trip?.stage === 'dates' && trip.datePollDeadline ? `Tell us if you're going and which dates work, by ${shortDate(trip.datePollDeadline)}.` : "Tell us if you're going and see where the plan stands."

  return (
    <>
    <Tracker />
    <Landing
      closer={{ text: `Dates first, then a site, then permits. ${what}`, href: '/', label: 'Update Status' }}
      hero={
        <>
          <h1 className="landing-rise text-[clamp(2.125rem,10.5vw,4.5rem)] font-extrabold leading-[0.95] tracking-[-0.025em] text-card xl:text-[3.5rem]">
            <span className="block">Hi, {first}.</span>
            <span className="block">{trip ? `Chuckfest ${trip.year} is on.` : 'Chuckfest is on.'}</span>
          </h1>
          <p className="mt-5 max-w-md text-lg leading-relaxed text-card/75">{what} It takes about 30 seconds, and you&apos;re already signed in.</p>
          <Link href="/" className={cn('mt-7', goldButton)}>
            Update Status
          </Link>
        </>
      }
    />
    </>
  )
}
