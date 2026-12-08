/* eslint-disable @next/next/no-img-element -- landing photos are served from the database at /media, in two pre-sized versions */
import { redirect } from 'next/navigation'
import { getMember } from '@/server/session'
import { listPastTrips } from '@/server/history'
import { countWord } from '@/lib/words'
import { buttonClass, cn } from '@/components/ui'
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

const CAMP_LIFE: { name: string; alt: string; caption: string }[] = [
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
]

const AFTER_DARK: { name: string; alt: string; caption: string; width: number; height: number }[] = [
  {
    name: 'cards',
    alt: 'Seven of the crew in puffy jackets around a camp table covered in playing cards, lit by lights hung on the rock and a pine above',
    caption: 'Card night under the lights.',
    width: 1600,
    height: 1205,
  },
  {
    name: 'redlights',
    alt: 'Camp chairs in a circle at night, washed in red light, with a string of colored lanterns in the trees',
    caption: 'It feels warmer if you use red lights.',
    width: 1600,
    height: 1172,
  },
]

const YEAR: [string, string][] = [
  ['Pick dates', 'Mark the summer weekends that work for you. The admins lock the winner.'],
  ['Pick a site', 'Vote for your favorites on a map that shows fires, smoke and snow.'],
  ['Get permits', 'Alarms go off before each permit window opens, so nobody sleeps through it.'],
  ['Confirm the crew', 'Say you’re in, grab a seat in a car and claim a piece of group gear.'],
  ['Go', 'Four nights of lakes, granite and good company.'],
]

const gutter = 'px-5 sm:px-8 lg:px-[max(2rem,calc((100vw-72rem)/2))]'

/** "Kings Canyon - Redwood Canyon" → the wider area, for the list of past trips. */
const areaOf = (location: string | null) => location?.split(' - ')[0] ?? null

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const params = await searchParams
  const next = typeof params.next === 'string' && params.next.startsWith('/') ? params.next : '/'
  if (await getMember()) redirect(next)
  const error = typeof params.error === 'string' ? params.error : undefined
  const summers = (await listPastTrips())
    .map(({ trip, siteName }) => ({ year: trip.year, place: siteName ?? trip.locationName ?? '', area: siteName ? areaOf(trip.locationName) : null }))
    .filter((t) => t.place)
    .sort((a, b) => a.year - b.year)

  return (
    <div className="min-h-dvh bg-paper">
      <header className="bg-night text-card xl:grid xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="flex flex-col justify-center px-4 pb-8 pt-6 sm:px-8 sm:pb-12 sm:pt-10 xl:py-14 xl:pl-[max(2rem,calc((100vw-80rem)/2))] xl:pr-12">
          <h1 className="text-4xl font-semibold tracking-[-0.02em] text-card sm:text-5xl">Chuckfest</h1>
          <p className="mt-2 max-w-md text-[17px] leading-relaxed text-card/80">
            Every summer since 2020, the same crew of friends walks into the High Sierra for four nights by a lake.
          </p>

          <section
            id="sign-in"
            aria-labelledby="sign-in-heading"
            className="landing-rise mt-6 scroll-mt-6 rounded-3xl bg-card p-6 text-ink shadow-[0_24px_60px_-20px_rgb(0_0_0/0.7)] ring-4 ring-gold/70 sm:mt-8 sm:max-w-xl sm:p-9"
          >
            <h2 id="sign-in-heading" className="text-5xl font-semibold leading-none tracking-[-0.02em] sm:text-6xl">
              Sign in
            </h2>
            <p className="mt-3 text-lg text-ink/80">Enter your email and we&apos;ll send you a link. No password to remember.</p>
            {error && (
              <p className="mt-4 rounded-lg bg-ember-soft px-3 py-2 text-[15px] text-ember">
                {error === 'link'
                  ? 'That personal link is no longer valid. Ask an admin for a new one, or use email below.'
                  : 'That sign-in link has expired or was already used. Request a new one.'}
              </p>
            )}
            <LoginForm next={next} />
            <p className="mt-4 text-[15px] text-muted">Got a personal link from an admin? Open that instead.</p>
          </section>
        </div>

        <div className="relative">
          <Photo
            name="crew"
            shape="hero"
            width={2000}
            height={1502}
            sizes="(min-width: 1280px) 55vw, 100vw"
            eager
            alt="Nine of the Chuckfest crew standing arm in arm on the grassy shore of an alpine lake, granite peaks behind them, several wearing Chuckfest T-shirts"
            className="block aspect-[4/3] w-full object-cover xl:absolute xl:inset-0 xl:aspect-auto xl:h-full"
          />
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1/5 bg-gradient-to-b from-night to-transparent xl:inset-y-0 xl:left-0 xl:right-auto xl:h-auto xl:w-28 xl:bg-gradient-to-r" />
        </div>
      </header>

      <main>
        <section aria-labelledby="why-heading" className={cn(gutter, 'grid gap-x-16 gap-y-6 py-16 sm:py-24 lg:grid-cols-[18rem_minmax(0,1fr)]')}>
          <h2 id="why-heading" className="text-3xl font-semibold leading-tight sm:text-4xl lg:sticky lg:top-10 lg:self-start">
            Why we go
          </h2>
          <div className="max-w-[40rem]">
            <p className="font-display text-[clamp(2rem,5.4vw,3.5rem)] font-semibold leading-[1.08] tracking-[-0.02em] text-pine">We count laughs, not grams.</p>
            <div className="mt-8 space-y-5 text-lg leading-[1.7] text-ink/90">
              <p>
                Chuckfest is the trip nobody skips if they can help it. Once a summer we shoulder packs that are heavier than they should be (we call it ultraheavy
                backpacking) and climb until the trees thin out and a lake appears under the granite.
              </p>
              <p>
                The days are for swimming, summits and doing nothing at all. The nights are for a real dinner, a card table, a string of lights and the same old
                stories, which get better every year.
              </p>
              <p className="font-display text-2xl font-semibold text-bark">Comfort isn&apos;t the enemy of adventure. It&apos;s what keeps everyone at the table long after dark.</p>
            </div>
          </div>
        </section>

        <figure className="relative bg-night">
          <Photo
            name="lights"
            shape="hero"
            width={2000}
            height={1125}
            sizes="100vw"
            alt="A camp at night: a circle of chairs among granite boulders under a string of warm lights hung between the pines"
            className="block aspect-[4/3] w-full object-cover sm:aspect-[16/9] lg:max-h-[44rem]"
          />
          <figcaption className={cn(gutter, 'absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent pb-5 pt-16 text-lg text-card sm:pb-8 sm:text-xl')}>
            Everyone deserves a beautiful outdoor living room in the mountains.
          </figcaption>
        </figure>

        <section aria-labelledby="crew-heading" className={cn(gutter, 'py-16 sm:py-24')}>
          <h2 id="crew-heading" className="max-w-2xl text-3xl font-semibold leading-tight sm:text-4xl">
            Same friends, somewhere new every summer
          </h2>
          <div className="mt-8 grid gap-8 sm:mt-10 md:grid-cols-2 md:gap-10">
            <figure>
              <Photo
                name="trailhead"
                shape="wide"
                width={1600}
                height={900}
                sizes="(min-width: 768px) 50vw, 100vw"
                alt="Eight of the crew grinning at a trailhead, wearing packs stacked high with sleeping pads and gear"
                className="aspect-[4/3] w-full rounded-xl object-cover"
              />
              <figcaption className="mt-3 text-[17px] text-ink/85">The bags are full and so are the hearts.</figcaption>
            </figure>
            <figure className="md:mt-20">
              <Photo
                name="summit"
                shape="wide"
                width={1600}
                height={1200}
                sizes="(min-width: 768px) 50vw, 100vw"
                alt="Six of the crew on a rocky summit holding a wooden Mt. Langley sign, with ranges of Sierra peaks behind them"
                className="aspect-[4/3] w-full rounded-xl object-cover"
              />
              <figcaption className="mt-3 text-[17px] text-ink/85">On top of Mt. Langley, 14,000 feet up.</figcaption>
            </figure>
          </div>

          {summers.length > 0 && (
            <div className="mt-14 border-t border-line pt-8 sm:mt-20">
              <h3 className="text-2xl font-semibold">{countWord(summers.length, { capital: true })} summers so far</h3>
              <ol className="mt-5 grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
                {summers.map((t) => (
                  <li key={t.year} className="flex items-baseline gap-4 border-b border-line py-3">
                    <span className="font-display text-xl font-semibold text-pine">{t.year}</span>
                    <span>
                      <span className="font-semibold">{t.place}</span>
                      {t.area && <span className="text-muted">, {t.area}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>

        <section aria-labelledby="camp-heading" className={cn(gutter, 'border-t border-line py-16 sm:py-24')}>
          <h2 id="camp-heading" className="text-3xl font-semibold leading-tight sm:text-4xl">
            Life at camp
          </h2>
          <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-8 sm:mt-10 sm:gap-x-6 lg:grid-cols-4">
            {CAMP_LIFE.map((p) => (
              <figure key={p.name}>
                <Photo
                  name={p.name}
                  shape="tall"
                  width={960}
                  height={1280}
                  sizes="(min-width: 1024px) 25vw, 50vw"
                  alt={p.alt}
                  className="aspect-[3/4] w-full rounded-xl object-cover"
                />
                <figcaption className="mt-3 text-[15px] leading-relaxed text-ink/85">{p.caption}</figcaption>
              </figure>
            ))}
          </div>
          <div className="mt-10 grid gap-8 sm:gap-6 md:grid-cols-2">
            {AFTER_DARK.map((p) => (
              <figure key={p.name}>
                <Photo
                  name={p.name}
                  shape="wide"
                  width={p.width}
                  height={p.height}
                  sizes="(min-width: 768px) 50vw, 100vw"
                  alt={p.alt}
                  className="aspect-[4/3] w-full rounded-xl object-cover"
                />
                <figcaption className="mt-3 text-[15px] leading-relaxed text-ink/85">{p.caption}</figcaption>
              </figure>
            ))}
          </div>
        </section>

        <section aria-labelledby="year-heading" className={cn(gutter, 'border-t border-line py-16 sm:py-24')}>
          <h2 id="year-heading" className="text-3xl font-semibold leading-tight sm:text-4xl">
            How a Chuckfest year works
          </h2>
          <ol className="mt-8 grid gap-x-8 gap-y-7 sm:mt-10 sm:grid-cols-2 lg:grid-cols-5">
            {YEAR.map(([title, body], i) => (
              <li key={title} className="border-t-2 border-pine pt-4">
                <p className="font-display text-3xl font-semibold text-pine">{i + 1}</p>
                <h3 className="mt-1 text-xl font-semibold">{title}</h3>
                <p className="mt-1.5 text-[15px] leading-relaxed text-ink/85">{body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="closer-heading" className="bg-pine text-card">
          <div className={cn(gutter, 'grid items-center gap-8 py-14 sm:grid-cols-[auto_1fr] sm:gap-12 sm:py-20')}>
            <div className="relative mx-auto w-52 sm:w-64">
              <img
                src={`/media/landing-chuck?v=${PHOTO_VERSION}`}
                width={640}
                height={640}
                alt="A portrait of Chuck, smiling"
                loading="lazy"
                decoding="async"
                className="aspect-square w-full rounded-full bg-night ring-4 ring-gold"
              />
              <span className="absolute -bottom-1 -left-2 -rotate-6 rounded-full bg-gold px-3 py-1 text-sm font-bold text-ink shadow">Chuck approves</span>
            </div>
            <div>
              <h2 id="closer-heading" className="text-4xl font-semibold leading-tight text-card sm:text-5xl">
                Here&apos;s to the next one
              </h2>
              <p className="mt-3 max-w-lg text-lg text-card/85">Dates first, then a site, then permits. Sign in and tell us which weekends work for you.</p>
              <a href="#sign-in" className={cn(buttonClass(), 'mt-6 h-12 bg-gold px-6 text-base text-ink hover:bg-gold/90')}>
                Sign in
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className={cn(gutter, 'bg-night py-6 text-sm text-card/70')}>Built for the Chuckfest crew. No ads, no passwords.</footer>
    </div>
  )
}
