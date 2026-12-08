import 'server-only'
import { and, asc, eq, like, ne, sql } from 'drizzle-orm'
import { db } from '@/db'
import { members, sessions, verifications } from '@/db/schema'
import { newToken } from '@/lib/tokens'
import { audit } from './trips'

export type Member = typeof members.$inferSelect

export const MIN_ADMINS = 2

export async function listMembers({ includeInactive = false } = {}) {
  return db
    .select()
    .from(members)
    .where(includeInactive ? undefined : eq(members.isActive, true))
    .orderBy(asc(members.name))
}

export async function getMemberById(id: string): Promise<Member | null> {
  const [m] = await db.select().from(members).where(eq(members.id, id))
  return m ?? null
}

/** E.164-ish: keep a leading +, strip formatting; assume US for 10 digits. */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null
  const digits = input.replace(/[^\d+]/g, '')
  if (/^\+\d{8,15}$/.test(digits)) return digits
  const bare = digits.replace(/\D/g, '')
  if (bare.length === 10) return `+1${bare}`
  if (bare.length === 11 && bare.startsWith('1')) return `+${bare}`
  throw new Error(`"${input}" doesn't look like a phone number`)
}

type ProfileFields = Partial<
  Pick<
    Member,
    | 'name'
    | 'phone'
    | 'emergencyContactName'
    | 'emergencyContactPhone'
    | 'emergencyContactEmail'
    | 'notifyEmail'
    | 'notifySms'
    | 'diet'
  >
>

/** A member editing their own profile. */
export async function updateProfile(memberId: string, patch: ProfileFields) {
  const clean = { ...patch }
  if ('phone' in clean) clean.phone = normalizePhone(clean.phone)
  if ('emergencyContactPhone' in clean) clean.emergencyContactPhone = normalizePhone(clean.emergencyContactPhone)
  if (clean.name !== undefined && !clean.name.trim()) throw new Error('Name is required')
  await db.update(members).set(clean).where(eq(members.id, memberId))
}

async function adminCount(excludingId?: string) {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(members)
    .where(and(eq(members.role, 'admin'), eq(members.isActive, true), excludingId ? ne(members.id, excludingId) : undefined))
  return n
}

export async function addMember(actorId: string, input: { name: string; email: string; phone?: string | null }) {
  const [m] = await db
    .insert(members)
    .values({ name: input.name.trim(), email: input.email.trim().toLowerCase(), phone: normalizePhone(input.phone) })
    .returning()
  await audit(actorId, 'member.add', { memberId: m.id })
  return m
}

export async function adminUpdateMember(
  actorId: string,
  id: string,
  patch: ProfileFields & Partial<Pick<Member, 'email' | 'role' | 'isActive'>>,
) {
  const demoting = patch.role === 'member' || patch.isActive === false
  if (demoting) {
    const target = await getMemberById(id)
    if (target?.role === 'admin' && (await adminCount(id)) < MIN_ADMINS) {
      throw new Error(`Chuckfest needs at least ${MIN_ADMINS} admins.`)
    }
  }
  const clean = { ...patch }
  if (clean.email) clean.email = clean.email.trim().toLowerCase()
  if ('phone' in clean) clean.phone = normalizePhone(clean.phone)
  await db.update(members).set(clean).where(eq(members.id, id))
  if (patch.isActive === false) await db.delete(sessions).where(eq(sessions.userId, id))
  await audit(actorId, 'member.update', { memberId: id, fields: Object.keys(patch) })
}

export const personalLinkPath = (token: string) => `/api/auth/personal-link?token=${token}`

/** A member's personal sign-in link path, creating one if they don't have it yet. */
export async function personalLinkFor(memberId: string): Promise<string> {
  const m = await getMemberById(memberId)
  if (!m) throw new Error('Unknown member')
  if (m.personalLinkToken) return personalLinkPath(m.personalLinkToken)
  const token = newToken()
  await db.update(members).set({ personalLinkToken: token }).where(eq(members.id, memberId))
  return personalLinkPath(token)
}

/**
 * Replace a member's personal link (e.g. if it leaked). The old link stops working and
 * anyone already signed in as that member, on any device, is signed out.
 */
export async function reissuePersonalLink(actorId: string, memberId: string): Promise<string> {
  const token = newToken()
  await db.update(members).set({ personalLinkToken: token }).where(eq(members.id, memberId))
  await db.delete(sessions).where(eq(sessions.userId, memberId))
  await audit(actorId, 'member.personal_link_reissue', { memberId })
  return personalLinkPath(token)
}

// ---------------------------------------------------------------------------
// Changing your own email: takes effect when the link sent to the new address is opened
// ---------------------------------------------------------------------------

const EMAIL_CHANGE = 'email-change:'
const EMAIL_CHANGE_HOURS = 24

/** Start an email change. Returns the confirmation token to put in the link. */
export async function requestEmailChange(memberId: string, newEmail: string): Promise<{ token: string; email: string }> {
  const email = newEmail.trim().toLowerCase()
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('That email address looks wrong')
  const me = await getMemberById(memberId)
  if (!me) throw new Error('Unknown member')
  if (me.email === email) throw new Error('That is already your email address')
  const [taken] = await db.select({ id: members.id }).from(members).where(eq(members.email, email))
  if (taken) throw new Error('Another member already uses that email address')
  // One pending change per member.
  await db.delete(verifications).where(and(like(verifications.identifier, `${EMAIL_CHANGE}%`), like(verifications.value, `%"memberId":"${memberId}"%`)))
  const token = newToken()
  await db.insert(verifications).values({
    identifier: `${EMAIL_CHANGE}${token}`,
    value: JSON.stringify({ memberId, email }),
    expiresAt: new Date(Date.now() + EMAIL_CHANGE_HOURS * 3_600_000),
  })
  return { token, email }
}

/** Finish an email change from the emailed link. Returns the new address, or null if the link is no good. */
export async function confirmEmailChange(token: string): Promise<string | null> {
  const [row] = await db.select().from(verifications).where(eq(verifications.identifier, `${EMAIL_CHANGE}${token}`))
  if (!row) return null
  await db.delete(verifications).where(eq(verifications.id, row.id))
  if (row.expiresAt < new Date()) return null
  const { memberId, email } = JSON.parse(row.value) as { memberId: string; email: string }
  const [taken] = await db.select({ id: members.id }).from(members).where(and(eq(members.email, email), ne(members.id, memberId)))
  if (taken) return null
  const [updated] = await db.update(members).set({ email }).where(eq(members.id, memberId)).returning({ id: members.id })
  if (!updated) return null
  await audit(memberId, 'member.email_change', { memberId })
  return email
}
