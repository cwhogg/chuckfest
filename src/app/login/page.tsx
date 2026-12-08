/* eslint-disable @next/next/no-img-element -- landing photos are served from the database at /media, in two pre-sized versions */
import { redirect } from 'next/navigation'
import { getMember } from '@/server/session'
import { Chuck } from '@/components/chuck'
import { buttonClass, cn } from '@/components/ui'
import { LoginForm } from './login-form'

export const metadata = { title: { absolute: 'ChuckFest' } }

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

const CARRIED: { name: string; alt: string; caption: string }[] = [
  {
    name: 'prep',
    alt: 'A camp table covered in diced tomatoes, onions and halved avocados, mid burrito assembly',
    caption: 'Nothing beats a home-cooked meal in the woods, knowing you hiked those heavy and ridiculous avocados up a mountain.',
  },
  {
    name: 'burrito',
    alt: 'Two hands holding an open steak burrito piled with tomato, avocado and lettuce',
    caption: 'Big ass steak burrito at 10,000 feet? Yes please.',
  },
  {
    name: 'hammock',
    alt: 'Someone lounging in a blue hammock strung between pines at the edge of a turquoise alpine lake',
    caption: 'What’s a little extra weight to lounge right on the lake?',
  },
  {
    name: 'beer',
    alt: 'Cans of beer wedged between rocks in a cold mountain creek',
    caption: 'You have not lived until you’ve had an almost cold and extraordinarily heavy beer you hiked up 4,000 feet.',
  },
]

const AFTER_DARK: { name: string; alt: string; caption: string; width: number; height: number }[] = [
  {
    name: 'cards',
    alt: 'Seven of the crew in puffy jackets around a camp table covered in playing cards, lit by lights hung on the rock and a pine above',
    caption: 'Card night, with a real table and somewhere to put your drink.',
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
  ['Go', 'Four nights of lakes, granite and a camp far nicer than it has any right to be.'],
]

const gutter = 'px-5 sm:px-8 lg:px-[max(2rem,calc((100vw-72rem)/2))]'

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const params = await searchParams
  const next = typeof params.next === 'string' && params.next.startsWith('/') ? params.next : '/'
  if (await getMember()) redirect(next)
  const error = typeof params.error === 'string' ? params.error : undefined

  return (
    <div className="min-h-dvh bg-paper">
      <header className="grid bg-night pb-10 text-card lg:grid-cols-[minmax(0,1fr)_25rem] lg:gap-x-12 lg:pb-0">
        <div className={cn(gutter, 'pt-8 sm:pt-12 lg:pr-0 lg:pt-14')}>
          <p className="text-[15px] font-medium text-gold-soft">Est. 2020 in the Sierra Nevada</p>
          <h1 className="landing-rise mt-1 text-[clamp(4.25rem,19vw,11.5rem)] font-semibold leading-[0.9] tracking-[-0.035em] text-card lg:text-[clamp(7rem,11.5vw,11.5rem)]">
            ChuckFest
          </h1>
          <p className="landing-rise mt-5 max-w-[34rem] text-lg leading-relaxed text-card/85 [animation-delay:120ms] sm:text-xl sm:leading-relaxed">
            Once a summer, a dozen friends haul far too much gear to a lake in the High Sierra. Because the best memories happen around a proper camp table, with
            lights.
          </p>
        </div>

        <div className="relative mt-8 lg:col-span-full lg:row-start-2 lg:mt-12">
          <Photo
            name="crew"
            shape="hero"
            width={2000}
            height={1502}
            sizes="100vw"
            eager
            alt="Nine of the ChuckFest crew standing arm in arm on the grassy shore of an alpine lake, granite peaks behind them, several wearing ChuckFest T-shirts"
            className="block aspect-[4/3] w-full object-cover object-[50%_62%] lg:aspect-[16/9] lg:max-h-[46rem]"
          />
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1/4 bg-gradient-to-b from-night to-transparent" />
        </div>

        <section
          id="sign-in"
          aria-labelledby="sign-in-heading"
          className="relative z-10 mx-4 -mt-8 scroll-mt-6 rounded-2xl bg-card p-5 text-ink shadow-[0_18px_40px_-18px_rgb(0_0_0/0.55)] sm:mx-8 sm:max-w-md sm:p-6 lg:col-start-2 lg:row-start-1 lg:mx-0 lg:mr-[max(2rem,calc((100vw-72rem)/2))] lg:mt-14 lg:max-w-none lg:self-end"
        >
          <h2 id="sign-in-heading" className="text-2xl font-semibold">
            Sign in to plan the next one
          </h2>
          <p className="mt-1.5 text-[15px] text-muted">
            Enter your email and we&apos;ll send you a sign-in link. If an admin sent you a personal link, open that instead.
          </p>
          {error && (
            <p className="mt-4 rounded-lg bg-ember-soft px-3 py-2 text-sm text-ember">
              {error === 'link'
                ? 'That personal link is no longer valid. Ask an admin for a new one, or use email below.'
                : 'That sign-in link has expired or was already used. Request a new one.'}
            </p>
          )}
          <LoginForm next={next} />
        </section>
      </header>

      <main>
        <section aria-labelledby="philosophy-heading" className={cn(gutter, 'grid gap-x-16 gap-y-6 py-16 sm:py-24 lg:grid-cols-[18rem_minmax(0,1fr)]')}>
          <h2 id="philosophy-heading" className="text-3xl font-semibold leading-tight sm:text-4xl lg:sticky lg:top-10 lg:self-start">
            The ultraheavy philosophy
          </h2>
          <div className="max-w-[40rem]">
            <p className="font-display text-[clamp(2rem,5.4vw,3.5rem)] font-semibold leading-[1.08] tracking-[-0.02em] text-pine">
              While others count grams, we count laughs.
            </p>
            <div className="mt-8 space-y-5 text-lg leading-[1.7] text-ink/90">
              <p>
                While others obsess over shaving ounces off their toothbrush handles, we&apos;re busy adding pounds of pure joy to our packs. Sure, our base weight
                might tip the scales at 45 pounds, but our spirits? Light as a feather.
              </p>
              <p>
                We believe comfort isn&apos;t the enemy of adventure. It&apos;s the secret ingredient that makes every trail memory worth keeping. Why eat cold beans
                from a titanium spork when you could dine like royalty at a proper camp table? Why sit on the hard ground when a comfortable chair awaits your weary
                bones at day&apos;s end? Why squint by headlamp when you can string lights across your camp living room?
              </p>
              <p className="font-display text-2xl font-semibold text-bark">Life&apos;s too short for uncomfortable camps.</p>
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

        <section aria-labelledby="pioneers-heading" className={cn(gutter, 'py-16 sm:py-24')}>
          <h2 id="pioneers-heading" className="max-w-xl text-3xl font-semibold leading-tight sm:text-4xl">
            The pioneers of ultraheavy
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
              <figcaption className="mt-3 text-[17px] text-ink/85">&ldquo;The bags are full and so are the hearts.&rdquo;</figcaption>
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
              <figcaption className="mt-3 text-[17px] text-ink/85">&ldquo;Ultraheavy is still hiking.&rdquo; On top of Mt. Langley.</figcaption>
            </figure>
          </div>
        </section>

        <section aria-labelledby="carried-heading" className={cn(gutter, 'border-t border-line py-16 sm:py-24')}>
          <h2 id="carried-heading" className="text-3xl font-semibold leading-tight sm:text-4xl">
            Weight worth carrying
          </h2>
          <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-8 sm:mt-10 sm:gap-x-6 lg:grid-cols-4">
            {CARRIED.map((p) => (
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
            How a ChuckFest year works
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
            <div className="relative mx-auto w-48 sm:w-60">
              <div className="aspect-square overflow-hidden rounded-full bg-night">
                <Chuck className="mt-[7%] w-full" />
              </div>
              <span className="absolute -bottom-1 -left-2 -rotate-6 rounded-full bg-gold px-3 py-1 text-sm font-bold text-ink shadow">Chuck approves</span>
            </div>
            <div>
              <h2 id="closer-heading" className="text-4xl font-semibold leading-tight text-card sm:text-5xl">
                Here&apos;s to the next one
              </h2>
              <p className="mt-3 max-w-lg text-lg text-card/85">Dates first, then a site, then permits. Sign in and tell us which weekends work for you.</p>
              <a href="#sign-in" className={cn(buttonClass(), 'mt-6 bg-gold text-ink hover:bg-gold/90')}>
                Sign in
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className={cn(gutter, 'bg-night py-6 text-sm text-card/70')}>Built for the ChuckFest crew. No ads, no passwords.</footer>
    </div>
  )
}
