import { beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { freshDb, seedMember } from './db'
import type { Db } from '@/db'
import { auditLog, notifications } from '@/db/schema'
import { PIXEL, openPixelPath, withOpenPixel } from '@/lib/email-open'
import { describeAction } from '@/lib/activity-text'
import { recordEmailOpen } from '@/server/email-opens'
import { getActivity } from '@/server/activity'

let db: Db
beforeEach(async () => {
  db = await freshDb()
})

const sendLogRow = async (memberId: string | null, over: Partial<typeof notifications.$inferInsert> = {}) =>
  (
    await db
      .insert(notifications)
      .values({ kind: 'invite_dates', dedupeKey: crypto.randomUUID(), memberId, recipient: 'x@example.com', channel: 'email', subject: 'Chuckfest 2027: Update your status!', status: 'sent', ...over })
      .returning()
  )[0]

describe('knowing an email was opened', () => {
  it('adds a one-pixel image to the end of the email', () => {
    const html = withOpenPixel('<html><body><p>Hello</p></body></html>', 'https://example.com' + openPixelPath('abc'))
    expect(html).toBe('<html><body><p>Hello</p><img src="https://example.com/api/email-open/abc" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px"></body></html>')
    expect(withOpenPixel('<p>No body tag</p>', 'https://x/p')).toMatch(/<\/p><img src="https:\/\/x\/p"/)
    // A real, tiny GIF.
    expect(String.fromCharCode(...PIXEL.slice(0, 6))).toBe('GIF89a')
  })

  it('records the open once, under the member the email went to, and shows it in Activity', async () => {
    const ann = await seedMember(db, { name: 'Ann' })
    // Sent ten minutes ago, so this is a person opening it and not the mail service on arrival.
    const mail = await sendLogRow(ann.id, { createdAt: new Date(Date.now() - 10 * 60_000) })
    expect(await recordEmailOpen(mail.id, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe(true)
    // Mail apps fetch the image again each time the message is shown.
    expect(await recordEmailOpen(mail.id, 'Mozilla/5.0 (iPhone)')).toBe(false)
    const rows = await db.select().from(auditLog).where(eq(auditLog.action, 'email.open'))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ memberId: ann.id, details: { notificationId: mail.id, subject: 'Chuckfest 2027: Update your status!', kind: 'invite_dates', secondsAfterSend: 600 } })
    expect(describeAction('email.open', rows[0].details)).toBe('Opened the email "Chuckfest 2027: Update your status!"')

    const feed = await getActivity(null)
    expect(feed.entries.map((e) => `${e.who}: ${e.what}`)).toContain('Ann: Opened the email "Chuckfest 2027: Update your status!"')
    expect(feed.people.find((p) => p.id === ann.id)?.lastActive?.what).toBe('Opened the email "Chuckfest 2027: Update your status!"')
  })

  it('ignores anything that is not one of our emails to a member', async () => {
    const ann = await seedMember(db, { name: 'Ann' })
    expect(await recordEmailOpen('not-an-id')).toBe(false)
    expect(await recordEmailOpen(crypto.randomUUID())).toBe(false)
    const text = await sendLogRow(ann.id, { channel: 'sms' })
    expect(await recordEmailOpen(text.id)).toBe(false)
    const noMember = await sendLogRow(null)
    expect(await recordEmailOpen(noMember.id)).toBe(false)
    expect(await db.select().from(auditLog)).toHaveLength(0)
  })

  it('keeps a scripted fetch of the image out of the feed', async () => {
    const ann = await seedMember(db, { name: 'Ann' })
    const mail = await sendLogRow(ann.id)
    await recordEmailOpen(mail.id, 'Mozilla/5.0 HeadlessChrome/131.0')
    expect((await getActivity(null)).entries).toHaveLength(0)
    expect((await getActivity(null, { includeChecks: true })).entries).toHaveLength(1)
  })
})

describe('an email whose images were loaded the moment it arrived', () => {
  it('is shown as the mail service loading it, and does not count as the person being active', async () => {
    const ann = await seedMember(db, { name: 'Ann' })
    const bob = await seedMember(db, { name: 'Bob' })
    const justSent = await sendLogRow(ann.id)
    const sentEarlier = await sendLogRow(bob.id, { createdAt: new Date(Date.now() - 20 * 60_000) })
    await recordEmailOpen(justSent.id, 'Mozilla/5.0')
    await recordEmailOpen(sentEarlier.id, 'Mozilla/5.0')
    const feed = await getActivity(null)
    expect(feed.entries.map((e) => `${e.who}: ${e.what}`).sort()).toEqual([
      'Ann: Their mail service loaded the email "Chuckfest 2027: Update your status!" as it arrived (not a sign it was read)',
      'Bob: Opened the email "Chuckfest 2027: Update your status!"',
    ])
    expect(feed.people.find((p) => p.id === ann.id)?.lastActive).toBeNull()
    expect(feed.people.find((p) => p.id === bob.id)?.lastActive?.what).toBe('Opened the email "Chuckfest 2027: Update your status!"')
  })
})
