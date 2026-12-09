import { NextResponse, type NextRequest } from 'next/server'
import { getSessionCookie } from 'better-auth/cookies'
import { fetchGlyphs } from '@/server/map-source'

/** Lettering for the trail map's labels, one range of characters at a time. */
export async function GET(request: NextRequest, { params }: RouteContext<'/api/map/fonts/[stack]/[range]'>) {
  if (!getSessionCookie(request)) return NextResponse.json({ error: 'Sign in to use the map' }, { status: 401 })
  const { stack, range } = await params
  try {
    const glyphs = await fetchGlyphs(decodeURIComponent(stack), range)
    if (!glyphs) return NextResponse.json({ error: 'No such lettering' }, { status: 404 })
    return new NextResponse(glyphs, { headers: { 'Content-Type': 'application/x-protobuf', 'Cache-Control': 'private, max-age=2592000' } })
  } catch {
    return NextResponse.json({ error: 'The map source could not be reached' }, { status: 502 })
  }
}
