import { redirect } from 'next/navigation'
import { getMember } from '@/server/session'
import { getActiveTrip } from '@/server/trips'
import { safeNextPath } from '@/lib/site-url'
import { Landing } from './landing'
import { LoginForm } from './login-form'

export const metadata = { title: { absolute: 'Chuckfest' } }

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const params = await searchParams
  const next = safeNextPath(typeof params.next === 'string' ? params.next : null)
  if (await getMember()) redirect(next)
  const error = typeof params.error === 'string' ? params.error : undefined
  const activeTrip = await getActiveTrip()

  return (
    <Landing
      closer={{ text: 'Dates first, then a site, then permits. Sign in and tell us which weekends work for you.', href: '#sign-in', label: 'Sign in' }}
      hero={
        <>
            <h1 className="landing-rise text-[clamp(2.125rem,10.5vw,4.5rem)] font-extrabold leading-[0.95] tracking-[-0.025em] text-card xl:text-[3.5rem]">
              {activeTrip ? (
                <>
                  <span className="block">Sign in to plan</span>
                  <span className="block">Chuckfest {activeTrip.year}</span>
                </>
              ) : (
                'Sign in to Chuckfest'
              )}
            </h1>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-card/75">Enter your email and we&apos;ll send you a link and a code. No password to remember, and you stay signed in on this device.</p>
            {error && (
              <p className="mt-5 max-w-md rounded-lg bg-ember-soft px-4 py-3 text-[15px] font-medium text-ember">
                {error === 'link'
                  ? 'That personal link is no longer valid. Ask an admin for a new one, or use email below.'
                  : 'That sign-in link has expired or was already used. Request a new one.'}
              </p>
            )}
            <LoginForm next={next} />
            <p className="mt-4 max-w-md text-[15px] text-card/60">Got a personal link from an admin? Open that instead.</p>
        </>
      }
    />
  )
}
