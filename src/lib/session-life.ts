/**
 * How long a sign-in lasts, and how it is kept alive.
 *
 * A session lasts 400 days from the last day the member used the site, so in practice people stay
 * signed in on a device until they sign out. 400 days is the longest a browser will keep a cookie.
 *
 * Two things have to move forward together: the cookie in the browser and the expiry in the database.
 * Pages cannot set cookies, so the request gate (src/proxy.ts) re-issues the cookie, at most once a
 * day, and the session check (src/server/session.ts) pushes the database expiry forward.
 */
const DAY = 60 * 60 * 24

/** Seconds a session lasts after it was last used. */
export const SESSION_LIFETIME = DAY * 400

/** The sign-in cookie, as the sign-in library names it: with the prefix on https, without on localhost. */
const SESSION_COOKIES = ['__Secure-better-auth.session_token', 'better-auth.session_token']

/** Present for a day after the sign-in cookie was last re-issued, so it is not re-sent on every request. */
export const KEEP_COOKIE = 'cf_keep'

function readCookies(header: string | null): Map<string, string> {
  const jar = new Map<string, string>()
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=')
    if (at > 0) jar.set(part.slice(0, at).trim(), part.slice(at + 1).trim())
  }
  return jar
}

/**
 * The Set-Cookie lines that give the sign-in cookie a fresh 400 days. Empty when there is no sign-in
 * cookie, or it was re-issued within the last day. The value is passed through untouched.
 */
export function renewalCookies(cookieHeader: string | null): string[] {
  const jar = readCookies(cookieHeader)
  if (jar.has(KEEP_COOKIE)) return []
  const name = SESSION_COOKIES.find((n) => jar.get(n))
  if (!name) return []
  const rest = (maxAge: number) => `Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${name.startsWith('__Secure-') ? '; Secure' : ''}`
  return [`${name}=${jar.get(name)}; ${rest(SESSION_LIFETIME)}`, `${KEEP_COOKIE}=1; ${rest(DAY)}`]
}

/** True once a session has been running for a day since its expiry was last pushed forward. */
export function dueForExtension(expiresAt: Date, now = new Date()): boolean {
  return expiresAt.getTime() - now.getTime() < (SESSION_LIFETIME - DAY) * 1000
}

export function extendedExpiry(now = new Date()): Date {
  return new Date(now.getTime() + SESSION_LIFETIME * 1000)
}
