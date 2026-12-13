import 'server-only'
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import { and, eq, gt } from 'drizzle-orm'
import { db } from '@/db'
import { verifications } from '@/db/schema'
import { SIGN_IN_CODE_DIGITS, SIGN_IN_CODE_MINUTES, SIGN_IN_CODE_TRIES, cleanSignInCode } from '@/lib/sign-in-code'
import { linkSecret } from './links'

/**
 * Sign-in codes. Every sign-in email carries a short code next to its button, because the button
 * opens the phone's browser and the Chuckfest app on a Home Screen is signed in separately.
 *
 * A member has one live code at a time. Only its fingerprint is stored, beside the number of
 * guesses made, as "fingerprint:guesses".
 */
const identifier = (memberId: string) => `sign-in-code:${memberId}`

function fingerprint(memberId: string, code: string) {
  return createHmac('sha256', linkSecret()).update(`code.${memberId}.${code}`).digest('base64url')
}

/** A new code for this member, replacing any earlier one. */
export async function issueSignInCode(memberId: string, now = new Date()): Promise<string> {
  const code = String(randomInt(0, 10 ** SIGN_IN_CODE_DIGITS)).padStart(SIGN_IN_CODE_DIGITS, '0')
  await db.delete(verifications).where(eq(verifications.identifier, identifier(memberId)))
  await db.insert(verifications).values({
    identifier: identifier(memberId),
    value: `${fingerprint(memberId, code)}:0`,
    expiresAt: new Date(now.getTime() + SIGN_IN_CODE_MINUTES * 60_000),
  })
  return code
}

/**
 * True when `typed` is this member's live code. A code works once. Each guess is counted before it
 * is checked, and counted only if nobody else counted at the same moment, so guessing in parallel
 * buys no extra tries.
 */
export async function redeemSignInCode(memberId: string, typed: string, now = new Date()): Promise<boolean> {
  const code = cleanSignInCode(typed)
  if (!code) return false
  const [row] = await db
    .select({ id: verifications.id, value: verifications.value })
    .from(verifications)
    .where(and(eq(verifications.identifier, identifier(memberId)), gt(verifications.expiresAt, now)))
  if (!row) return false
  const at = row.value.lastIndexOf(':')
  const stored = row.value.slice(0, at)
  const guesses = Number(row.value.slice(at + 1)) + 1
  const counted = await db
    .update(verifications)
    .set({ value: `${stored}:${guesses}` })
    .where(and(eq(verifications.id, row.id), eq(verifications.value, row.value)))
    .returning({ id: verifications.id })
  if (!counted.length) return false
  const expected = Buffer.from(stored)
  const given = Buffer.from(fingerprint(memberId, code))
  const right = expected.length === given.length && timingSafeEqual(expected, given)
  if (right || guesses >= SIGN_IN_CODE_TRIES) await db.delete(verifications).where(eq(verifications.id, row.id))
  return right
}
