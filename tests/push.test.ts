import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { createECDH } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { freshDb, seedMember } from './db'
import type { Db } from '@/db'
import { auditLog, notifications, pushSubscriptions } from '@/db/schema'
import { goingAsk, sitesAsk } from '@/emails/messages'
import { describeAction } from '@/lib/activity-text'
import { deliver } from '@/server/jobs'
import { verifyLaunchKey } from '@/server/links'
import { cleanPushDevice, pushKeys, pushRoster, removePushDevice, savePushDevice, sendPush, sendTestPush, setPushTransport } from '@/server/push'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'

/** What a browser hands over, for a made-up device. */
function device(name: string, host = 'web.push.apple.com') {
  return { endpoint: `https://${host}/${name}`, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } }
}

let db: Db
let outbox: { endpoint: string; payload: { title: string; body: string; url: string; tag: string } }[]
let answers: Record<string, number>

beforeEach(async () => {
  db = await freshDb()
  outbox = []
  answers = {}
  setPushTransport(async (to, payload) => {
    const status = answers[to.endpoint] ?? 201
    if (status < 300) outbox.push({ endpoint: to.endpoint, payload: JSON.parse(payload) })
    return status
  })
})
afterEach(() => {
  setPushTransport(null)
  delete process.env.EMAILS_DISABLED
})

describe('the keys notifications are signed with', () => {
  it('are a real key pair, and the same every time', () => {
    const { publicKey, privateKey } = pushKeys()
    const check = createECDH('prime256v1')
    check.setPrivateKey(Buffer.from(privateKey, 'base64url'))
    expect(check.getPublicKey().toString('base64url')).toBe(publicKey)
    expect(Buffer.from(publicKey, 'base64url')).toHaveLength(65)
    expect(pushKeys()).toEqual({ publicKey, privateKey })
  })
})

describe('turning notifications on for a device', () => {
  it('remembers the device for the member, once, and says so in the activity log', async () => {
    const member = await seedMember(db, { name: 'Alex Example' })
    await savePushDevice(member.id, device('alex-iphone'), IPHONE, true)
    // The app checks in again every day: no second device, no second log line.
    await savePushDevice(member.id, device('alex-iphone'), IPHONE, true)
    const rows = await db.select().from(pushSubscriptions)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ memberId: member.id, device: 'iPhone', installed: true })
    const log = await db.select().from(auditLog).where(eq(auditLog.action, 'push.on'))
    expect(log).toHaveLength(1)
    expect(describeAction('push.on', log[0].details as Record<string, unknown>)).toBe('Turned on notifications on an iPhone, in the Home Screen app')
    expect(await pushRoster()).toEqual([{ memberId: member.id, name: 'Alex Example', devices: 1 }])
  })

  it('only accepts a device from the companies that deliver notifications', () => {
    expect(cleanPushDevice(device('x', 'fcm.googleapis.com')).endpoint).toBe('https://fcm.googleapis.com/x')
    expect(cleanPushDevice(device('x', 'updates.push.services.mozilla.com')).endpoint).toContain('mozilla.com')
    for (const bad of [
      device('x', 'example.com'),
      device('x', 'push.apple.com.example.com'),
      { ...device('x'), endpoint: 'http://web.push.apple.com/x' },
      { ...device('x'), endpoint: 'https://web.push.apple.com:8443/x' },
      { endpoint: 'https://web.push.apple.com/x', keys: { p256dh: 'short', auth: 'a'.repeat(22) } },
      { endpoint: 'https://web.push.apple.com/x' },
      null,
      'a string',
    ]) {
      expect(() => cleanPushDevice(bad)).toThrow(/did not hand over/)
    }
  })

  it('moves a device to whoever is signed in on it now', async () => {
    const first = await seedMember(db, { name: 'First' })
    const second = await seedMember(db, { name: 'Second' })
    await savePushDevice(first.id, device('shared'), ANDROID, false)
    await savePushDevice(second.id, device('shared'), ANDROID, false)
    expect((await pushRoster()).map((m) => m.name)).toEqual(['Second'])
  })

  it('is forgotten when the member turns it off, and only by its owner', async () => {
    const member = await seedMember(db)
    const other = await seedMember(db)
    await savePushDevice(member.id, device('mine'), ANDROID, false)
    await removePushDevice(other.id, device('mine').endpoint)
    expect(await db.select().from(pushSubscriptions)).toHaveLength(1)
    await removePushDevice(member.id, device('mine').endpoint)
    expect(await db.select().from(pushSubscriptions)).toHaveLength(0)
    const [log] = await db.select().from(auditLog).where(eq(auditLog.action, 'push.off'))
    expect(describeAction('push.off', log.details as Record<string, unknown>)).toBe('Turned off notifications on an Android phone')
  })
})

describe('sending a notification', () => {
  it('goes to every device the member has, and a tap opens the right page already signed in', async () => {
    const member = await seedMember(db, { personalLinkToken: 'a-personal-link-token-for-tests' })
    await savePushDevice(member.id, device('phone'), IPHONE, true)
    await savePushDevice(member.id, device('laptop', 'fcm.googleapis.com'), 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131', false)
    const result = await sendPush({ kind: 'ask_sites', dedupeKey: 'k1', memberId: member.id, title: 'Help pick where we go', body: 'Vote on the sites.', path: '/sites' })
    expect(result).toEqual({ status: 'sent' })
    expect(outbox.map((o) => o.endpoint).sort()).toEqual(['https://fcm.googleapis.com/laptop', 'https://web.push.apple.com/phone'])
    const { title, body, url, tag } = outbox[0].payload
    expect({ title, body, tag }).toEqual({ title: 'Help pick where we go', body: 'Vote on the sites.', tag: 'ask_sites' })
    const opened = new URL(url, 'https://chuckfest.example')
    expect(opened.pathname).toBe('/api/auth/app-launch')
    expect(opened.searchParams.get('next')).toBe('/sites')
    expect(verifyLaunchKey(opened.searchParams.get('k')!, member.id, 'a-personal-link-token-for-tests')).toBe(true)
    const [row] = await db.select().from(notifications)
    expect(row).toMatchObject({ channel: 'push', status: 'sent', recipient: '2 devices', subject: 'Help pick where we go' })
  })

  it('is not sent twice for the same reminder', async () => {
    const member = await seedMember(db)
    await savePushDevice(member.id, device('phone'), IPHONE, true)
    const msg = { kind: 'ask_going', dedupeKey: 'same', memberId: member.id, title: 'T', body: 'B', path: '/' }
    expect(await sendPush(msg)).toEqual({ status: 'sent' })
    expect(await sendPush(msg)).toEqual({ status: 'duplicate' })
    expect(outbox).toHaveLength(1)
  })

  it('does nothing, and logs nothing, for a member with no devices', async () => {
    const member = await seedMember(db)
    expect(await sendPush({ kind: 'ask_going', dedupeKey: 'k', memberId: member.id, title: 'T', body: 'B', path: '/' })).toBeNull()
    expect(await db.select().from(notifications)).toHaveLength(0)
  })

  it('forgets a device its maker says is gone, and still reaches the others', async () => {
    const member = await seedMember(db)
    await savePushDevice(member.id, device('old-phone'), IPHONE, true)
    await savePushDevice(member.id, device('new-phone'), IPHONE, true)
    answers['https://web.push.apple.com/old-phone'] = 410
    expect(await sendPush({ kind: 'k', dedupeKey: 'k', memberId: member.id, title: 'T', body: 'B', path: '/' })).toEqual({ status: 'sent' })
    expect((await db.select().from(pushSubscriptions)).map((d) => d.endpoint)).toEqual(['https://web.push.apple.com/new-phone'])
  })

  it('reports a failure when no device could be reached, so the next run tries again', async () => {
    const member = await seedMember(db)
    await savePushDevice(member.id, device('phone'), IPHONE, true)
    answers['https://web.push.apple.com/phone'] = 500
    const msg = { kind: 'k', dedupeKey: 'k', memberId: member.id, title: 'T', body: 'B', path: '/' }
    expect((await sendPush(msg))?.status).toBe('failed')
    answers = {}
    expect(await sendPush(msg)).toEqual({ status: 'sent' })
  })

  it('obeys the switch that stops all sending', async () => {
    const member = await seedMember(db)
    await savePushDevice(member.id, device('phone'), IPHONE, true)
    process.env.EMAILS_DISABLED = 'true'
    expect(await sendPush({ kind: 'k', dedupeKey: 'k', memberId: member.id, title: 'T', body: 'B', path: '/' })).toEqual({ status: 'skipped' })
    expect(outbox).toHaveLength(0)
  })

  it('has a test the member can send themselves', async () => {
    const member = await seedMember(db)
    expect(await sendTestPush(member.id)).toBeNull()
    await savePushDevice(member.id, device('phone'), IPHONE, true)
    expect(await sendTestPush(member.id)).toEqual({ status: 'sent' })
    expect(outbox[0].payload.title).toBe('Notifications are on')
  })
})

describe('reminders', () => {
  it('carry a notification that says the same thing as the email and opens the same page', () => {
    const going = goingAsk(2027, '2026-12-31', 'https://chuckfest.example/api/auth/email-link?m=1&e=2&s=3&next=%2F')
    expect(going.push).toEqual({ title: 'Chuckfest 2027: Please tell us if you are going!', body: "We're picking dates for Chuckfest 2027 and we haven't heard from you yet.", path: '/' })
    const sites = sitesAsk(2027, 3, 'https://chuckfest.example/api/auth/email-link?m=1&e=2&s=3&next=%2Fsites')
    expect(sites.push?.path).toBe('/sites')
    expect(sites.push?.title).toBe(sites.subject)
    // A link that goes somewhere else never becomes the page a notification opens.
    expect(goingAsk(2027, null, 'https://elsewhere.example/?next=//evil.example').push?.path).toBe('/')
  })

  it('go out as a notification as well as an email, to a member with notifications on', async () => {
    process.env.EMAILS_DISABLED = 'true' // no real email from a test; the notification is switched off with it
    const member = await seedMember(db)
    await savePushDevice(member.id, device('phone'), IPHONE, true)
    const results = await deliver(member, goingAsk(2027, null, 'https://chuckfest.example/x?next=%2F'), 'ask_going', 'ask_going:t:m:now')
    expect(results).toHaveLength(2)
    const rows = await db.select().from(notifications)
    expect(rows.map((r) => r.channel).sort()).toEqual(['email', 'push'])
    // Someone with email reminders off still gets the notification they turned on.
    delete process.env.EMAILS_DISABLED
    const quiet = await seedMember(db, { notifyEmail: false })
    await savePushDevice(quiet.id, device('quiet-phone'), IPHONE, true)
    expect(await deliver(quiet, goingAsk(2027, null, 'https://chuckfest.example/x?next=%2F'), 'ask_going', 'ask_going:t:q:now')).toEqual([{ status: 'sent' }])
    expect(outbox.map((o) => o.endpoint)).toEqual(['https://web.push.apple.com/quiet-phone'])
  })
})
