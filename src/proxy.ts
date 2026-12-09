import { NextResponse, type NextRequest } from 'next/server'
import { getSessionCookie } from 'better-auth/cookies'
import { renewalCookies } from '@/lib/session-life'

// Optimistic check only: pages and actions verify the session themselves.
export function proxy(request: NextRequest) {
  if (!getSessionCookie(request)) {
    const url = new URL('/login', request.url)
    if (request.nextUrl.pathname !== '/') url.searchParams.set('next', request.nextUrl.pathname)
    return NextResponse.redirect(url)
  }
  // Keep people signed in: give the sign-in cookie a fresh lifetime, at most once a day.
  const response = NextResponse.next()
  for (const cookie of renewalCookies(request.headers.get('cookie'))) response.headers.append('Set-Cookie', cookie)
  return response
}

// /media/landing-* are the public landing-page photos; every other /media image needs a session.
export const config = {
  matcher: ['/((?!api|login|media/landing-|_next/static|_next/image|favicon.ico|.*\\..*).*)'],
}
