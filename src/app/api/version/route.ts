/** The id of the build that is live now; pages compare it with their own (src/lib/freshness.ts). */
export const dynamic = 'force-dynamic'

export function GET() {
  return Response.json({ build: process.env.VERCEL_GIT_COMMIT_SHA ?? 'dev' }, { headers: { 'Cache-Control': 'no-store' } })
}
