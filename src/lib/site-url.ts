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

/** Every origin a request may legitimately come from on this deployment. */
export function trustedOrigins() {
  const production = process.env.VERCEL_PROJECT_PRODUCTION_URL
  // A custom domain is served both with and without "www"; sign-in must work on either.
  const twin = production ? (production.startsWith('www.') ? production.slice(4) : `www.${production}`) : undefined
  const hosts = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, production, twin]
  return [...new Set([siteOrigin(), ...hosts.filter(Boolean).map((h) => `https://${h}`)])]
}

/**
 * A path on this site to send someone to after sign-in. Anything that could leave the
 * site ("//other.example", "/\\other.example", a full URL) becomes "/".
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/'
  return next
}
