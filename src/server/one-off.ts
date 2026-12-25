import 'server-only'
import { eq, like } from 'drizzle-orm'
import { db } from '@/db'
import { members, settings } from '@/db/schema'
import { oneOffEmail } from '@/emails/messages'
import { ONE_OFF_BUTTONS, cleanOneOff, paragraphsOf, type OneOffEmail } from '@/lib/one-off'
import { describeDelivery, sendToGroup, type EmailPreview } from './jobs'
import { audit } from './trips'

// One-off emails are written by an admin for one member: a personal note, not a template. Each
// is one row in the settings table, so the wording lives in the database and never in the code.
const PREFIX = 'email.oneoff.'

type Stored = Omit<OneOffEmail, 'id'> & { createdAt: string }

/** Every one-off email, drafts first (newest first), then the sent ones (latest first). */
export async function listOneOffs(): Promise<(OneOffEmail & { createdAt: string })[]> {
  const rows = await db.select().from(settings).where(like(settings.key, `${PREFIX}%`))
  const all = rows.map((r) => ({ id: r.key.slice(PREFIX.length), ...(r.value as Stored) }))
  return all.sort((a, b) => Number(!!a.sentAt) - Number(!!b.sentAt) || (b.sentAt ?? b.createdAt).localeCompare(a.sentAt ?? a.createdAt))
}

async function load(id: string): Promise<Stored> {
  const [row] = await db.select().from(settings).where(eq(settings.key, PREFIX + id))
  if (!row) throw new Error('That email is no longer there. Reload the page.')
  return row.value as Stored
}

const store = (id: string, value: Stored) => db.insert(settings).values({ key: PREFIX + id, value }).onConflictDoUpdate({ target: settings.key, set: { value } })

async function activeMember(memberId: string) {
  const [member] = await db.select().from(members).where(eq(members.id, memberId))
  if (!member?.isActive) throw new Error('That member is no longer active.')
  return member
}

/** Start a draft for one member. Subject and body may be empty: they are checked when it is sent. */
export async function createOneOff(memberId: string, draft: { subject?: string; body?: string; path?: string } = {}, now = new Date()): Promise<string> {
  await activeMember(memberId)
  const id = crypto.randomUUID()
  const path = draft.path && draft.path in ONE_OFF_BUTTONS ? (draft.path as OneOffEmail['path']) : '/dates'
  await store(id, { memberId, subject: draft.subject?.trim() ?? '', body: paragraphsOf(draft.body ?? '').join('\n\n'), path, createdAt: now.toISOString() })
  return id
}

/**
 * Keep what has been written so far. A sent email cannot be changed. Returns the text as it is
 * now stored, which is tidied (spare spaces and blank lines removed) and so may differ from what was typed.
 */
export async function saveOneOff(id: string, draft: { subject: string; body: string; path: string }) {
  const current = await load(id)
  if (current.sentAt) throw new Error('That email has already been sent, so it cannot be changed.')
  const kept = {
    subject: draft.subject.replace(/\s+/g, ' ').trim(),
    body: paragraphsOf(draft.body).join('\n\n'),
    path: draft.path in ONE_OFF_BUTTONS ? (draft.path as OneOffEmail['path']) : current.path,
  }
  await store(id, { ...current, ...kept })
  return kept
}

export async function deleteOneOff(id: string) {
  await db.delete(settings).where(eq(settings.key, PREFIX + id))
}

/** The email as its member would receive it, from the text given (which may not be saved yet). Changes nothing. */
export async function previewOneOff(id: string, draft: { subject: string; body: string; path: string }): Promise<EmailPreview> {
  const current = await load(id)
  const member = await activeMember(current.memberId)
  const text = cleanOneOff(draft)
  const msg = oneOffEmail({ subject: text.subject, paragraphs: paragraphsOf(text.body), button: ONE_OFF_BUTTONS[text.path], url: '#' })
  return { subject: msg.subject, html: msg.html, to: `${member.name} only.` }
}

/**
 * Send a one-off email to its member, exactly as written on the screen: the text is stored first,
 * then sent, then marked as sent. Sending twice is refused.
 */
export async function sendOneOff(actorId: string, id: string, draft: { subject: string; body: string; path: string }, now = new Date()): Promise<string> {
  const current = await load(id)
  if (current.sentAt) throw new Error('That email has already been sent.')
  const member = await activeMember(current.memberId)
  const text = cleanOneOff(draft)
  await store(id, { ...current, ...text })
  const summary = await sendToGroup(
    `oneoff:${id}`,
    [member],
    'one_off',
    (link) => oneOffEmail({ subject: text.subject, paragraphs: paragraphsOf(text.body), button: ONE_OFF_BUTTONS[text.path], url: link }),
    text.path,
  )
  if (summary.reached) {
    await store(id, { ...current, ...text, sentAt: now.toISOString() })
    await audit(actorId, 'email.one_off', { to: member.name, subject: text.subject })
  }
  return describeDelivery(summary)
}
