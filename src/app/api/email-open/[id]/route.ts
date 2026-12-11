import { PIXEL } from '@/lib/email-open'
import { recordEmailOpen } from '@/server/email-opens'

/**
 * The one-pixel image in a tracked email. Loading it records that the email was opened, then
 * answers with the image whatever happened, so a mail app never shows a broken picture.
 */
export async function GET(request: Request, { params }: RouteContext<'/api/email-open/[id]'>) {
  try {
    await recordEmailOpen((await params).id, request.headers.get('user-agent'))
  } catch (err) {
    console.error('Could not record an email open', err)
  }
  return new Response(PIXEL, { headers: { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, private', 'Content-Length': String(PIXEL.length) } })
}
