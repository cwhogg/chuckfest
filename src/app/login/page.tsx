/* eslint-disable @next/next/no-img-element -- landing photos are served from the database at /media, in two pre-sized versions */
import { redirect } from 'next/navigation'
import { getMember } from '@/server/session'
import { listPastTrips } from '@/server/history'
import { getActiveTrip } from '@/server/trips'
import { countWord } from '@/lib/words'
import { safeNextPath } from '@/lib/site-url'
import { cn } from '@/components/ui'
import { LoginForm } from './login-form'

export const metadata = { title: { absolute: 'Chuckfest' } }

/** Bump when a landing photo is replaced, so browsers and the CDN fetch the new one. */
const PHOTO_VERSION = 1

type PhotoShape = 'wide' | 'tall' | 'hero'
const WIDTHS: Record<PhotoShape, [number, number]> = { wide: [800, 1600], tall: [480, 960], hero: [1000, 2000] }

function Photo({
  name,
  alt,
  shape,
  width,
  height,
  sizes,
  eager,
  className,
}: {
  name: string
  alt: string
  shape: PhotoShape
  width: number
  height: number
  sizes: string
  eager?: boolean
  className?: string
}) {
  const [small, large] = WIDTHS[shape]
  const src = (size: 'sm' | 'lg') => `/media/landing-${name}-${size}?v=${PHOTO_VERSION}`
  return (
    <img
      src={src('lg')}
      srcSet={`${src('sm')} ${small}w, ${src('lg')} ${large}w`}
      sizes={sizes}
      width={width}
      height={height}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      fetchPriority={eager ? 'high' : undefined}
      decoding="async"
      className={className}
    />
  )
}

type CampPhoto = { name: string; alt: string; caption: string; wide?: boolean }

/** Laid out as a mosaic: on wide screens each row is one wide photo and two tall ones. */
const CAMP_LIFE: CampPhoto[] = [
  {
    name: 'cards',
    wide: true,
    alt: 'Seven of the crew in puffy jackets around a camp table covered in playing cards, lit by lights hung on the rock and a pine above',
    caption: 'Card night under the lights.',
  },
  {
    name: 'prep',
    alt: 'A camp table covered in diced tomatoes, onions and halved avocados, mid burrito assembly',
    caption: 'Dinner is a group project. Yes, somebody carried the avocados.',
  },
  {
    name: 'burrito',
    alt: 'Two hands holding an open steak burrito piled with tomato, avocado and lettuce',
    caption: 'Steak burritos at 10,000 feet.',
  },
  {
    name: 'hammock',
    alt: 'Someone lounging in a blue hammock strung between pines at the edge of a turquoise alpine lake',
    caption: 'An afternoon with nowhere to be.',
  },
  {
    name: 'beer',
    alt: 'Cans of beer wedged between rocks in a cold mountain creek',
    caption: 'The creek keeps the beer almost cold.',
  },
  {
    name: 'redlights',
    wide: true,
    alt: 'Camp chairs in a circle at night, washed in red light, with a string of colored lanterns in the trees',
    caption: 'It feels warmer if you use red lights.',
  },
]

const YEAR: [string, string][] = [
  ['Pick dates', 'Mark the summer weekends that work for you. The admins lock the winner.'],
  ['Pick a site', 'Vote for your favorites on a map that shows fires, smoke and snow.'],
  ['Get permits', 'Alarms go off before each permit window opens, so nobody sleeps through it.'],
  ['Confirm the crew', 'Say you’re in, grab a seat in a car and claim a piece of group gear.'],
  ['Go', 'Four nights of lakes, granite and good company.'],
]

const shell = 'mx-auto w-full max-w-[84rem] px-5 sm:px-10'
const fmt = (n: number) => n.toLocaleString('en-US')

/** "Kings Canyon - Redwood Canyon" → the wider area, for the list of past trips. */
const areaOf = (location: string | null) => location?.split(' - ')[0] ?? null

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const params = await searchParams
  const next = safeNextPath(typeof params.next === 'string' ? params.next : null)
  if (await getMember()) redirect(next)
  const error = typeof params.error === 'string' ? params.error : undefined
  const [pastTrips, activeTrip] = await Promise.all([listPastTrips(), getActiveTrip()])
  const summers = pastTrips
    .map(({ trip, siteName }) => ({
      year: trip.year,
      place: siteName ?? trip.locationName ?? '',
      area: siteName ? areaOf(trip.locationName) : null,
      miles: trip.hikeMiles,
      campFt: trip.campElevationFt,
    }))
    .filter((t) => t.place)
    .sort((a, b) => b.year - a.year)
  const highest = Math.max(0, ...summers.map((t) => t.campFt ?? 0))

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <header className="bg-night text-card xl:grid xl:min-h-[44rem] xl:grid-cols-[minmax(0,11fr)_minmax(0,13fr)]">
        <div
          id="sign-in"
          className="relative isolate flex flex-col overflow-hidden px-5 pb-10 pt-6 sm:px-10 sm:pb-12 sm:pt-8 xl:pl-[max(2.5rem,calc((100vw-84rem)/2+2.5rem))] xl:pr-16"
        >
          <img src="/topo.svg" alt="" aria-hidden className="pointer-events-none absolute inset-0 -z-10 h-full w-full object-cover opacity-[0.11]" />
          <p className="flex items-center gap-2.5 font-display text-2xl font-extrabold tracking-[-0.01em]">
            <img src="/tent.svg" alt="" aria-hidden width={30} height={28} className="h-7 w-auto" />
            Chuckfest
          </p>

          <div className="my-auto pb-10 pt-12 xl:py-12">
            <h1 className="landing-rise text-[clamp(2.5rem,12vw,4.5rem)] font-extrabold leading-[0.95] tracking-[-0.025em] text-card xl:text-[min(4.5vw,4.5rem)]">
              {activeTrip ? (
                <>
                  <span className="block">Sign in to plan</span>
                  <span className="block">Chuckfest {activeTrip.year}</span>
                </>
              ) : (
                'Sign in to Chuckfest'
              )}
            </h1>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-card/75">Enter your email and we&apos;ll send you a link. No password to remember, and you stay signed in on this device.</p>
            {error && (
              <p className="mt-5 max-w-md rounded-lg bg-ember-soft px-4 py-3 text-[15px] font-medium text-ember">
                {error === 'link'
                  ? 'That personal link is no longer valid. Ask an admin for a new one, or use email below.'
                  : 'That sign-in link has expired or was already used. Request a new one.'}
              </p>
            )}
            <LoginForm next={next} />
            <p className="mt-4 max-w-md text-[15px] text-card/60">Got a personal link from an admin? Open that instead.</p>
          </div>

          <p className="max-w-sm text-[15px] leading-relaxed text-card/60">
            Every summer since 2020, the same crew of friends walks into the High Sierra for four nights by a lake.
          </p>
        </div>

        <Photo
          name="crew"
          shape="hero"
          width={2000}
          height={1502}
          sizes="(min-width: 1280px) 55vw, 100vw"
          eager
          alt="Nine of the Chuckfest crew standing arm in arm on the grassy shore of an alpine lake, granite peaks behind them, several wearing Chuckfest T-shirts"
          className="block aspect-[4/3] w-full object-cover sm:aspect-[16/9] xl:aspect-auto xl:h-full"
        />
      </header>

      <main>
        <section aria-labelledby="why-heading" className={cn(shell, 'grid gap-x-16 gap-y-8 py-20 sm:py-28 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end')}>
          <h2 id="why-heading" className="text-[clamp(3rem,9vw,6.5rem)] font-extrabold leading-[0.92] tracking-[-0.03em]">
            Overpacked on purpose.
          </h2>
          <div className="max-w-[34rem] space-y-5 text-lg leading-[1.65] text-ink/85 lg:pb-3">
            <p>
              Chuckfest is the trip nobody skips if they can help it. Once a summer we shoulder packs that are heavier than they should be (we call it ultraheavy
              backpacking) and climb until the trees thin out and a lake appears under the granite.
            </p>
            <p>
              The days are for swimming, summits and doing nothing at all. The nights are for a real dinner, a card table, a string of lights and the same old
              stories, which get better every year.
            </p>
            <p className="font-semibold text-ink">The extra weight earns its keep. It&apos;s why everyone is still at the table long after dark.</p>
          </div>
        </section>

        <figure>
          <Photo
            name="lights"
            shape="hero"
            width={2000}
            height={1125}
            sizes="100vw"
            alt="A camp at night: a circle of chairs among granite boulders under a string of warm lights hung between the pines"
            className="block aspect-[4/3] w-full object-cover sm:aspect-[16/9] lg:aspect-[21/9]"
          />
          <figcaption className={cn(shell, 'pt-4 text-[15px] text-muted')}>Everyone deserves a beautiful outdoor living room in the mountains.</figcaption>
        </figure>

        <section aria-labelledby="crew-heading" className={cn(shell, 'py-20 sm:py-28')}>
          <h2 id="crew-heading" className="max-w-[20ch] text-balance text-[clamp(2.25rem,6vw,4rem)] font-extrabold leading-[0.98] tracking-[-0.025em]">
            Same friends, somewhere new every summer
          </h2>
          <div className="mt-10 grid gap-x-8 gap-y-10 sm:mt-14 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] md:items-end lg:gap-x-12">
            <figure>
              <Photo
                name="trailhead"
                shape="wide"
                width={1600}
                height={900}
                sizes="(min-width: 768px) 58vw, 100vw"
                alt="Eight of the crew grinning at a trailhead, wearing packs stacked high with sleeping pads and gear"
                className="aspect-[3/2] w-full rounded-md object-cover"
              />
              <figcaption className="mt-3 text-[15px] text-muted">The bags are full and so are the hearts.</figcaption>
            </figure>
            <figure>
              <Photo
                name="summit"
                shape="wide"
                width={1600}
                height={1200}
                sizes="(min-width: 768px) 42vw, 100vw"
                alt="Six of the crew on a rocky summit holding a wooden Mt. Langley sign, with ranges of Sierra peaks behind them"
                className="aspect-[4/3] w-full rounded-md object-cover"
              />
              <figcaption className="mt-3 text-[15px] text-muted">On top of Mt. Langley, 14,000 feet up.</figcaption>
            </figure>
          </div>

          {summers.length > 0 && (
            <div className="mt-20 sm:mt-28">
              <h3 className="text-[clamp(1.75rem,4vw,2.5rem)] font-extrabold leading-none tracking-[-0.02em]">
                {countWord(summers.length, { capital: true })} summers so far
              </h3>
              <table className="mt-6 w-full border-collapse text-left sm:mt-8">
                <thead>
                  <tr className="border-b-2 border-ink text-sm text-muted">
                    <th scope="col" className="py-2.5 pr-4 font-medium">
                      Year
                    </th>
                    <th scope="col" className="py-2.5 pr-4 font-medium">
                      Camp
                    </th>
                    <th scope="col" className="hidden py-2.5 pr-4 font-medium md:table-cell">
                      Where
                    </th>
                    <th scope="col" className="hidden py-2.5 pr-4 text-right font-medium sm:table-cell">
                      Hike in
                    </th>
                    <th scope="col" className="py-2.5 text-right font-medium">
                      Camp elevation
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {summers.map((t) => (
                    <tr key={t.year} className="border-b border-line align-baseline">
                      <th scope="row" className="py-4 pr-4 font-display text-2xl font-extrabold tabular-nums sm:text-3xl">
                        {t.year}
                      </th>
                      <td className="py-4 pr-4">
                        <span className="text-lg font-semibold sm:text-xl">{t.place}</span>
                        {t.area && <span className="block text-[15px] text-muted md:hidden">{t.area}</span>}
                      </td>
                      <td className="hidden py-4 pr-4 text-muted md:table-cell">{t.area}</td>
                      <td className="hidden py-4 pr-4 text-right tabular-nums text-muted sm:table-cell">{t.miles != null ? `${t.miles} mi` : ''}</td>
                      <td className="whitespace-nowrap py-4 text-right text-lg font-semibold tabular-nums">
                        {t.campFt != null && t.campFt === highest && (
                          <span className="mr-2 hidden rounded-full bg-gold px-2.5 py-0.5 align-middle text-xs font-semibold text-night sm:inline-block">Highest</span>
                        )}
                        {t.campFt != null ? `${fmt(t.campFt)} ft` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section aria-labelledby="camp-heading" className="bg-card">
          <div className={cn(shell, 'py-20 sm:py-28')}>
            <h2 id="camp-heading" className="text-[clamp(2.25rem,6vw,4rem)] font-extrabold leading-[0.98] tracking-[-0.025em]">
              Life at camp
            </h2>
            <div className="mt-10 grid grid-cols-2 gap-x-4 gap-y-8 sm:mt-14 sm:gap-x-6 lg:grid-cols-4 lg:gap-y-10">
              {CAMP_LIFE.map((p) => (
                <figure key={p.name} className={cn('flex flex-col', p.wide && 'col-span-2')}>
                  <Photo
                    name={p.name}
                    shape={p.wide ? 'wide' : 'tall'}
                    width={p.wide ? 1600 : 960}
                    height={p.wide ? 1200 : 1280}
                    sizes={p.wide ? '(min-width: 1024px) 50vw, 100vw' : '(min-width: 1024px) 25vw, 50vw'}
                    alt={p.alt}
                    className={cn('w-full rounded-md object-cover', p.wide ? 'aspect-[4/3] lg:aspect-auto lg:h-0 lg:grow' : 'aspect-[3/4]')}
                  />
                  <figcaption className="mt-3 text-[15px] leading-snug text-muted lg:min-h-[2.75em]">{p.caption}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>

        <section aria-labelledby="year-heading" className={cn(shell, 'py-20 sm:py-28')}>
          <h2 id="year-heading" className="text-[clamp(2.25rem,6vw,4rem)] font-extrabold leading-[0.98] tracking-[-0.025em]">
            How a Chuckfest year works
          </h2>
          <ol className="mt-10 grid gap-x-8 gap-y-8 sm:mt-14 sm:grid-cols-2 lg:grid-cols-5">
            {YEAR.map(([title, body], i) => (
              <li key={title} className="border-t-2 border-ink pt-4">
                <p className="font-display text-5xl font-extrabold leading-none tabular-nums text-pine">{i + 1}</p>
                <h3 className="mt-4 text-xl font-bold">{title}</h3>
                <p className="mt-1.5 text-[15px] leading-relaxed text-ink/75">{body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="closer-heading" className="bg-night text-card">
          <div className={cn(shell, 'grid items-center gap-10 py-20 sm:grid-cols-[auto_1fr] sm:gap-16 sm:py-24')}>
            <div className="relative mx-auto w-52 sm:w-64">
              <img
                src={`/media/landing-chuck?v=${PHOTO_VERSION}`}
                width={640}
                height={640}
                alt="A portrait of Chuck, smiling"
                loading="lazy"
                decoding="async"
                className="aspect-square w-full rounded-full ring-[3px] ring-gold ring-offset-4 ring-offset-night"
              />
              <span className="absolute -bottom-1 -left-3 -rotate-6 rounded-full bg-gold px-3.5 py-1 font-display text-sm font-extrabold text-night">Chuck approves</span>
            </div>
            <div>
              <h2 id="closer-heading" className="text-[clamp(2.75rem,7vw,5rem)] font-extrabold leading-[0.95] tracking-[-0.03em] text-card">
                Here&apos;s to the next one
              </h2>
              <p className="mt-5 max-w-lg text-lg leading-relaxed text-card/75">Dates first, then a site, then permits. Sign in and tell us which weekends work for you.</p>
              <a
                href="#sign-in"
                className="mt-8 inline-flex h-14 items-center rounded-xl bg-gold px-8 font-display text-lg font-bold text-night transition-colors hover:bg-[#ffc543] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold"
              >
                Sign in
              </a>
            </div>
          </div>
          <p className={cn(shell, 'border-t border-card/15 py-6 text-sm text-card/55')}>Built for the Chuckfest crew. No ads, no passwords.</p>
        </section>
      </main>
    </div>
  )
}
