import { beforeEach, describe, expect, it, vi } from 'vitest'

const sent: { to: string; kind: string; subject?: string; text?: string; html?: string }[] = []
vi.mock('@/server/notify', () => ({
  sendEmail: vi.fn(async (m) => {
    sent.push({ to: m.to, kind: m.kind, subject: m.subject, text: m.text, html: m.html })
    return { status: 'sent' }
  }),
  sendSms: vi.fn(async () => ({ status: 'sent' })),
}))

import { freshDb, seedMember } from './db'
import type { Db } from '@/db'
import { auditLog } from '@/db/schema'
import { createOneOff, deleteOneOff, listOneOffs, previewOneOff, saveOneOff, sendOneOff } from '@/server/one-off'
import { cleanOneOff, paragraphsOf } from '@/lib/one-off'
import { describeAction } from '@/lib/activity-text'

let db: Db
beforeEach(async () => {
  db = await freshDb()
  sent.length = 0
})

const BODY = 'Bo,\n\nThank you for answering the poll.\nIt helps.\n\n\n  Any chance the week of June 16 works?  \n\nChris'

describe('one-off emails', () => {
  it('are kept as drafts, previewed without a link, and sent once to that one member as written', async () => {
    const chris = await seedMember(db, { name: 'Chris Admin', role: 'admin', email: 'chris@x.com' })
    const bo = await seedMember(db, { name: 'Bo Early', email: 'bo@x.com' })
    await seedMember(db, { name: 'Other', email: 'other@x.com' })

    const id = await createOneOff(bo.id, { subject: 'Bo: any chance?', body: BODY })
    expect(await listOneOffs()).toMatchObject([{ id, memberId: bo.id, subject: 'Bo: any chance?', path: '/dates' }])

    // Edits are stored without sending anything.
    const draft = { subject: 'Bo: is the week of June 16 absolutely a no?', body: BODY, path: '/dates' }
    // Saving returns the text as stored: tidied, which is what a later visit to the page is given.
    expect(await saveOneOff(id, { ...draft, subject: `  ${draft.subject} ` })).toEqual({ subject: draft.subject, body: (await listOneOffs())[0].body, path: '/dates' })
    const preview = await previewOneOff(id, draft)
    expect(preview).toMatchObject({ subject: draft.subject, to: 'Bo Early only.' })
    expect(preview.html).toContain('Thank you for answering the poll.<br>It helps.')
    expect(preview.html).toContain('href="#"')
    expect(preview.html).not.toContain('/api/auth/')
    expect(sent).toEqual([])

    expect(await sendOneOff(chris.id, id, draft)).toBe('Sent to 1 of 1 member.')
    expect(sent.map((s) => [s.to, s.kind, s.subject])).toEqual([['bo@x.com', 'one_off', draft.subject]])
    expect(sent[0].text!.startsWith('Bo,\n\nThank you for answering the poll.\nIt helps.\n\nAny chance the week of June 16 works?\n\nChris\n\nOpen my dates: ')).toBe(true)
    const link = new URL(sent[0].text!.split('Open my dates: ')[1])
    expect(link.searchParams.get('next')).toBe('/dates')
    expect(link.searchParams.get('m')).toBe(bo.id)
    // Apart from the link, what went out is what was previewed.
    expect(sent[0].html!.replace(/href="[^"]*"/, 'href="#"')).toBe(preview.html)

    // It is marked sent, cannot be sent or changed again, and is in the activity record.
    const [after] = await listOneOffs()
    expect(after.sentAt).toBeTruthy()
    await expect(sendOneOff(chris.id, id, draft)).rejects.toThrow(/already been sent/)
    await expect(saveOneOff(id, draft)).rejects.toThrow(/already been sent/)
    expect(sent).toHaveLength(1)
    const [entry] = (await db.select().from(auditLog)).filter((a) => a.action === 'email.one_off')
    expect(describeAction(entry.action, entry.details)).toBe('Sent a one-off email to Bo Early: "Bo: is the week of June 16 absolutely a no?"')

    await deleteOneOff(id)
    expect(await listOneOffs()).toEqual([])
  })

  it('refuse an empty email, a member who has left, and a draft that is gone', async () => {
    const chris = await seedMember(db, { name: 'Chris Admin', role: 'admin', email: 'chris@x.com' })
    const gone = await seedMember(db, { name: 'Gone', email: 'gone@x.com', isActive: false })
    await expect(createOneOff(gone.id)).rejects.toThrow(/no longer active/)
    const id = await createOneOff(chris.id)
    await expect(sendOneOff(chris.id, id, { subject: ' ', body: 'Hello', path: '/dates' })).rejects.toThrow(/subject/)
    await expect(sendOneOff(chris.id, id, { subject: 'Hi', body: ' \n\n ', path: '/dates' })).rejects.toThrow(/Write the email/)
    await expect(sendOneOff(chris.id, 'no-such-id', { subject: 'Hi', body: 'Hello', path: '/dates' })).rejects.toThrow(/no longer there/)
    expect(sent).toEqual([])
  })

  it('tidy the text: paragraphs on blank lines, and an unknown page falls back to Dates', () => {
    expect(paragraphsOf(BODY)).toEqual(['Bo,', 'Thank you for answering the poll.\nIt helps.', 'Any chance the week of June 16 works?', 'Chris'])
    expect(cleanOneOff({ subject: '  Two   spaces ', body: 'a\r\n\r\nb', path: '/elsewhere' })).toEqual({ subject: 'Two spaces', body: 'a\n\nb', path: '/dates' })
  })
})
