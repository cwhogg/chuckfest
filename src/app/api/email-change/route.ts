import { NextResponse, type NextRequest } from 'next/server'
import { confirmEmailChange } from '@/server/members'
import { siteOrigin } from '@/lib/site-url'

/** The link emailed to a member's new address. Opening it makes that address theirs. */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token') ?? ''
  const email = token.length >= 20 ? await confirmEmailChange(token) : null
  return NextResponse.redirect(new URL(`/me?email=${email ? 'updated' : 'expired'}`, siteOrigin()))
}
