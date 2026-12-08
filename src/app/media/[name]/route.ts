import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { media } from '@/db/schema'
import { getMember } from '@/server/session'

/** Photos on the public landing page. Everything else is for signed-in members only. */
const isPublic = (name: string) => name.startsWith('landing-')

/** Images stored in the database, so photos of the crew stay out of the public repo. */
export async function GET(_req: Request, ctx: RouteContext<'/media/[name]'>) {
  const { name } = await ctx.params
  if (!isPublic(name) && !(await getMember())) return new Response('Sign in to see this', { status: 401 })
  const [row] = await db.select().from(media).where(eq(media.name, name))
  if (!row) return new Response('Not found', { status: 404 })
  return new Response(Buffer.from(row.dataBase64, 'base64'), {
    headers: {
      'Content-Type': row.contentType,
      // Public photos are cached at the CDN; bump the ?v= in the page when one is replaced.
      'Cache-Control': isPublic(name) ? 'public, max-age=86400, s-maxage=2592000' : 'private, max-age=86400',
    },
  })
}
