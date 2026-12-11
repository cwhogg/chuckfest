/**
 * The app's public origin. APP_URL wins; on a Vercel preview it is the branch URL
 * (so links don't point at production); on production, the production domain.
 */
export function siteOrigin() {
  if (process.env.APP_URL) return process.env.APP_URL
  const env = process.env.VERCEL_ENV
  const host =
    env === 'preview'
      ? (process.env.VERCEL_BRANCH_URL ?? process.env.VERCEL_URL)
      : env === 'production'
        ? process.env.VERCEL_PROJECT_PRODUCTION_URL
        : undefined
  return host ? `https://${host}` : 'http://localhost:3000'
}

/**
 * Every origin a request may legitimately come from on this deployment. The site can be
 * reached at more than one address (the custom domain and the vercel.app one); list the
 * extra ones in EXTRA_TRUSTED_ORIGINS, comma-separated, so sign-in works on each of them.
 */
export function trustedOrigins() {
  const production = process.env.VERCEL_PROJECT_PRODUCTION_URL
  // A custom domain is served both with and without "www"; sign-in must work on either.
  const twin = production ? (production.startsWith('www.') ? production.slice(4) : `www.${production}`) : undefined
  const hosts = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, production, twin]
  const extra = (process.env.EXTRA_TRUSTED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => /^https:\/\/[a-z0-9.-]+$/i.test(o))
  return [...new Set([siteOrigin(), ...hosts.filter(Boolean).map((h) => `https://${h}`), ...extra])]
}

/**
 * Where a link in an email lands. Someone who has never signed in and is headed for the date
 * poll sees the landing page first (/hello, already signed in), so nobody's first sight of
 * Chuckfest is a form. This also covers invitations sent before /hello existed, whose links
 * point straight at /dates. Everyone else goes where the link says.
 */
export function emailLanding(next: string | null | undefined, hasSignedInBefore: boolean): string {
  const path = safeNextPath(next)
  return !hasSignedInBefore && path === '/dates' ? '/hello' : path
}

/**
 * A path on this site to send someone to after sign-in. Anything that could leave the
 * site ("//other.example", "/\\other.example", a full URL) becomes "/".
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/'
  return next
}
