import { NextResponse } from 'next/server'
import { hmsKmlUrl, parseHmsKml } from '@/lib/smoke'

/**
 * Latest NOAA HMS smoke plumes over California as GeoJSON (today's file, else the most
 * recent of the two days before). `date` says which day the data is for. When NOAA cannot
 * be reached at all, `unavailable` is true so the map can say so instead of showing clear skies.
 */
export async function GET() {
  const now = new Date()
  let reached = false
  for (const daysAgo of [0, 1, 2]) {
    const day = new Date(now.getTime() - daysAgo * 86_400_000)
    try {
      const res = await fetch(hmsKmlUrl(day), { next: { revalidate: 3600 }, signal: AbortSignal.timeout(8000) })
      reached = true
      if (!res.ok) continue
      const data = parseHmsKml(await res.text())
      return NextResponse.json(
        { date: day.toISOString().slice(0, 10), unavailable: false, ...data },
        { headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=7200' } },
      )
    } catch {
      // Try the previous day's file.
    }
  }
  return NextResponse.json({ date: null, unavailable: !reached, type: 'FeatureCollection', features: [] })
}
