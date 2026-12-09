import { NextResponse, type NextRequest } from 'next/server'
import { getSessionCookie } from 'better-auth/cookies'
import { fetchTile, tileAllowed } from '@/server/map-source'

// A week in the browser. Trail data changes slowly, and a saved offline area keeps its own copy.
const CACHE = 'private, max-age=604800'

/** One map tile for the trail map. Signed-in members only; see src/server/map-source.ts. */
export async function GET(request: NextRequest, { params }: RouteContext<'/api/map/tiles/[z]/[x]/[y]'>) {
  if (!getSessionCookie(request)) return NextResponse.json({ error: 'Sign in to use the map' }, { status: 401 })
  const p = await params
  const [z, x, y] = [p.z, p.x, p.y].map((v) => (/^\d{1,7}$/.test(v) ? Number(v) : NaN))
  if (!tileAllowed(z, x, y)) return NextResponse.json({ error: 'No map tile there' }, { status: 404 })
  try {
    const tile = await fetchTile(z, x, y)
    // An empty tile is a normal answer: there is nothing drawn there.
    return new NextResponse(tile ?? new ArrayBuffer(0), { headers: { 'Content-Type': 'application/x-protobuf', 'Cache-Control': CACHE } })
  } catch {
    return NextResponse.json({ error: 'The map source could not be reached' }, { status: 502 })
  }
}
