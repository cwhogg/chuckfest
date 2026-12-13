import 'server-only'
import { createECDH, createHash, createHmac } from 'node:crypto'
import webpush from 'web-push'
import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { members, pushSubscriptions } from '@/db/schema'
import { deviceLabel } from '@/lib/device'
import { siteOrigin } from '@/lib/site-url'
import { linkSecret } from './links'
import { claim, finish, type Base, type SendResult } from './notify'
import { launchKeyFor } from './trip-map'
import { audit } from './trips'

/**
 * Notifications on members' phones and computers. A member turns them on per device; from then
 * on every reminder that is emailed is also sent to each of their devices, and tapping it opens
 * Chuckfest on the page the email's button would have.
 *
 * On an iPhone this only works inside the Chuckfest app on the Home Screen, which is also the
 * one place an email's button cannot open.
 */

const PRODUCTION = 'https://www.suckitdolphin.app'
/** A notification nobody saw within three days is no longer worth delivering. */
const KEEP_SECONDS = 3 * 86_400
const MAX_DEVICES = 8
/** The companies that deliver notifications to devices. Nothing is ever sent to any other address. */
const DELIVERY_HOSTS = ['fcm.googleapis.com', '.push.apple.com', '.push.services.mozilla.com', '.notify.windows.com']

export type PushDevice = { endpoint: string; p256dh: string; auth: string }

let keys: { publicKey: string; privateKey: string } | undefined

/**
 * The pair of keys that proves a notification comes from Chuckfest. They are worked out from
 * the app's signing secret, so there is nothing extra to set up or to lose. If that secret ever
 * changes, devices are asked again the next time their owner opens the app (see push-client.ts).
 */
export function pushKeys() {
  if (keys) return keys
  let seed = createHmac('sha256', linkSecret()).update('push.keys.v1').digest()
  const curve = createECDH('prime256v1')
  for (;;) {
    try {
      curve.setPrivateKey(seed)
      break
    } catch {
      // One seed in billions is not a usable key; take the next.
      seed = createHash('sha256').update(seed).digest()
    }
  }
  keys = { publicKey: curve.getPublicKey().toString('base64url'), privateKey: seed.toString('base64url') }
  return keys
}

/** Hands one message to the company that delivers to this device; answers with its HTTP status. */
type Transport = (device: PushDevice, payload: string) => Promise<number>

const overTheAir: Transport = async (device, payload) => {
  const origin = siteOrigin()
  try {
    const answer = await webpush.sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, payload, {
      vapidDetails: { subject: origin.startsWith('https://') ? origin : PRODUCTION, ...pushKeys() },
      TTL: KEEP_SECONDS,
      urgency: 'normal',
    })
    return answer.statusCode
  } catch (err) {
    if (err instanceof webpush.WebPushError) return err.statusCode
    throw err
  }
}

let transport = overTheAir

/** For tests: stand in for the delivery companies. Pass null to put the real thing back. */
export function setPushTransport(stub: Transport | null) {
  transport = stub ?? overTheAir
}

const KEY = /^[A-Za-z0-9_-]+$/

/** What a browser hands over when notifications are turned on, checked. Throws when it is not that. */
export function cleanPushDevice(input: unknown): PushDevice {
  const raw = (input ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }
  const endpoint = typeof raw.endpoint === 'string' ? raw.endpoint : ''
  const p256dh = typeof raw.keys?.p256dh === 'string' ? raw.keys.p256dh.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_') : ''
  const auth = typeof raw.keys?.auth === 'string' ? raw.keys.auth.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_') : ''
  let host = ''
  try {
    const url = new URL(endpoint)
    if (url.protocol === 'https:' && !url.username && !url.port) host = url.hostname
  } catch {
    // Not an address at all.
  }
  const known = DELIVERY_HOSTS.some((h) => (h.startsWith('.') ? host.endsWith(h) : host === h))
  if (!known || endpoint.length > 1000 || !KEY.test(p256dh) || p256dh.length !== 87 || !KEY.test(auth) || auth.length < 16 || auth.length > 44) {
    throw new Error('This browser did not hand over what is needed for notifications.')
  }
  return { endpoint, p256dh, auth }
}

/**
 * Remember a device for a member. Safe to call again for the same device (the app does, to keep
 * its details fresh); a device that changes hands moves to whoever is signed in on it now.
 */
export async function savePushDevice(memberId: string, input: unknown, userAgent: string | null, installed: boolean) {
  const device = cleanPushDevice(input)
  const label = deviceLabel(userAgent)
  const [before] = await db.select({ memberId: pushSubscriptions.memberId }).from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, device.endpoint))
  await db
    .insert(pushSubscriptions)
    .values({ memberId, ...device, device: label, installed })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { memberId, p256dh: device.p256dh, auth: device.auth, device: label, installed } })
  if (before?.memberId === memberId) return
  await audit(memberId, 'push.on', { device: label, installed })
  const mine = await db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.memberId, memberId)).orderBy(desc(pushSubscriptions.createdAt))
  const extra = mine.slice(MAX_DEVICES).map((d) => d.id)
  if (extra.length) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, extra))
}

/** Forget a device: the member turned notifications off on it, or signed out of it. */
export async function removePushDevice(memberId: string, endpoint: string) {
  const [gone] = await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.memberId, memberId))).returning({ memberId: pushSubscriptions.memberId, device: pushSubscriptions.device, installed: pushSubscriptions.installed })
  if (gone) await audit(memberId, 'push.off', { device: gone.device, installed: gone.installed })
}

/** Who has notifications on, and on how many devices, by name. For the admins' page. */
export async function pushRoster(): Promise<{ memberId: string; name: string; devices: number }[]> {
  const rows = await db
    .select({ memberId: members.id, name: members.name })
    .from(pushSubscriptions)
    .innerJoin(members, eq(members.id, pushSubscriptions.memberId))
    .where(eq(members.isActive, true))
    .orderBy(asc(members.name))
  const byMember = new Map<string, { memberId: string; name: string; devices: number }>()
  for (const r of rows) byMember.set(r.memberId, { ...r, devices: (byMember.get(r.memberId)?.devices ?? 0) + 1 })
  return [...byMember.values()]
}

export type PushMessage = Base & { memberId: string; title: string; body: string; /** The page a tap opens, e.g. "/sites". */ path: string }

/**
 * Send a notification to every device a member has turned them on for. Null when they have
 * none, so nothing is logged for people who only get email. Logged and sent at most once per
 * `dedupeKey`, like an email. A device its maker says is gone is forgotten.
 */
export async function sendPush(msg: PushMessage): Promise<SendResult | null> {
  const devices = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.memberId, msg.memberId))
  if (!devices.length) return null
  const id = await claim(msg, 'push', devices.length === 1 ? (devices[0].device ?? '1 device') : `${devices.length} devices`, msg.title)
  if (!id) return { status: 'duplicate' }
  if (process.env.EMAILS_DISABLED === 'true') {
    await finish(id, 'skipped', 'kill switch on')
    return { status: 'skipped' }
  }
  // The tap goes through the member's own key, so it lands signed in even if the app's sign-in has lapsed.
  const url = `/api/auth/app-launch?k=${encodeURIComponent(await launchKeyFor(msg.memberId))}&next=${encodeURIComponent(msg.path)}`
  const payload = JSON.stringify({ title: msg.title.slice(0, 120), body: msg.body.slice(0, 300), url, tag: msg.kind })
  const reached: string[] = []
  const gone: string[] = []
  const errors: string[] = []
  for (const device of devices) {
    try {
      const status = await transport(device, payload)
      if (status >= 200 && status < 300) reached.push(device.id)
      // Gone, or no longer accepting this app's key: either way the device has to turn notifications on again.
      else if (status === 404 || status === 410 || status === 403) gone.push(device.id)
      else errors.push(`${device.device ?? 'device'}: ${status}`)
    } catch (err) {
      errors.push(`${device.device ?? 'device'}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  if (gone.length) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, gone))
  if (reached.length) await db.update(pushSubscriptions).set({ lastSentAt: new Date() }).where(inArray(pushSubscriptions.id, reached))
  if (reached.length) {
    await finish(id, 'sent')
    return { status: 'sent' }
  }
  if (errors.length) {
    await finish(id, 'failed', errors.join('; ').slice(0, 500))
    return { status: 'failed', error: errors.join('; ') }
  }
  await finish(id, 'skipped', 'notifications are no longer on for any of their devices')
  return { status: 'skipped' }
}

/** A notification the member asks for themselves, to see that it arrives. */
export async function sendTestPush(memberId: string, now = new Date()) {
  return sendPush({
    kind: 'push_test',
    dedupeKey: `push_test:${memberId}:${now.getTime()}`,
    memberId,
    title: 'Notifications are on',
    body: 'This is how a Chuckfest reminder will look on this device. Tap it to open the app.',
    path: '/me',
  })
}
