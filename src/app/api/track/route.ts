import { getMember } from '@/server/session'
import { recordEvents } from '@/server/tracking'

/** Page views, presses and errors sent by a signed-in member's browser. Anything else is ignored. */
export async function POST(request: Request) {
  try {
    const member = await getMember()
    if (member) await recordEvents(member.id, request.headers.get('user-agent'), await request.json())
  } catch (err) {
    console.error('Could not record a visit event', err)
  }
  return new Response(null, { status: 204 })
}
