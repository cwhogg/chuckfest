import { describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { KEEP_COOKIE, SESSION_LIFETIME, dueForExtension, extendedExpiry, renewalCookies } from '@/lib/session-life'
import { proxy } from '@/proxy'

const DAY = 24 * 60 * 60 * 1000
const TOKEN = 'abc123.s%2Bg%3D%3D'

describe('staying signed in', () => {
  it('a session lasts 400 days from when it was last used', () => {
    expect(SESSION_LIFETIME).toBe(400 * 24 * 60 * 60)
    const now = new Date('2026-12-08T12:00:00Z')
    expect(extendedExpiry(now).toISOString()).toBe('2028-01-12T12:00:00.000Z')
  })

  it('pushes the expiry forward once a day, and brings older 90-day sessions up to 400 days', () => {
    const now = new Date('2026-12-08T12:00:00Z')
    expect(dueForExtension(extendedExpiry(now), now)).toBe(false)
    expect(dueForExtension(extendedExpiry(now), new Date(now.getTime() + DAY - 60_000))).toBe(false)
    expect(dueForExtension(extendedExpiry(now), new Date(now.getTime() + DAY + 60_000))).toBe(true)
    // Signed in today under the old 90-day rule.
    expect(dueForExtension(new Date(now.getTime() + 90 * DAY), now)).toBe(true)
  })

  it('re-issues the sign-in cookie for 400 days without changing its value', () => {
    const [session, keep] = renewalCookies(`theme=dark; __Secure-better-auth.session_token=${TOKEN}`)
    expect(session).toBe(`__Secure-better-auth.session_token=${TOKEN}; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax; Secure`)
    expect(keep).toBe(`${KEEP_COOKIE}=1; Path=/; Max-Age=86400; HttpOnly; SameSite=Lax; Secure`)
  })

  it('uses the plain cookie name on localhost, where there is no https', () => {
    const [session] = renewalCookies(`better-auth.session_token=${TOKEN}`)
    expect(session).toBe(`better-auth.session_token=${TOKEN}; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax`)
  })

  it('does nothing without a sign-in cookie, or when it was re-issued in the last day', () => {
    expect(renewalCookies(null)).toEqual([])
    expect(renewalCookies('theme=dark')).toEqual([])
    expect(renewalCookies('__Secure-better-auth.session_token=')).toEqual([])
    expect(renewalCookies(`__Secure-better-auth.session_token=${TOKEN}; ${KEEP_COOKIE}=1`)).toEqual([])
  })
})

describe('the request gate', () => {
  const visit = (path: string, cookie?: string) => proxy(new NextRequest(`https://www.suckitdolphin.app${path}`, cookie ? { headers: { cookie } } : undefined))

  it('sends a signed-out visitor to sign in, remembering where they were going', () => {
    const response = visit('/dates')
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('https://www.suckitdolphin.app/login?next=%2Fdates')
    expect(response.headers.getSetCookie()).toEqual([])
  })

  it('renews the sign-in cookie on a visit, then leaves it alone for a day', () => {
    const first = visit('/', `__Secure-better-auth.session_token=${TOKEN}`)
    expect(first.headers.get('location')).toBeNull()
    expect(first.headers.getSetCookie()).toEqual([
      `__Secure-better-auth.session_token=${TOKEN}; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax; Secure`,
      `${KEEP_COOKIE}=1; Path=/; Max-Age=86400; HttpOnly; SameSite=Lax; Secure`,
    ])
    const second = visit('/', `__Secure-better-auth.session_token=${TOKEN}; ${KEEP_COOKIE}=1`)
    expect(second.headers.getSetCookie()).toEqual([])
  })
})
