import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Sign-in links that go out in emails. Unlike a member's personal link, these expire,
 * so a forwarded reminder stops working as a key to the account.
 */
const EMAIL_LINK_DAYS = 7

function secret() {
  const value = process.env.BETTER_AUTH_SECRET
  if (!value && process.env.NODE_ENV === 'production') throw new Error('BETTER_AUTH_SECRET is not set')
  return value ?? 'development-only-secret'
}

function sign(memberId: string, expires: number) {
  return createHmac('sha256', secret()).update(`${memberId}.${expires}`).digest('base64url')
}

/** Path of a link that signs `memberId` in and lands on `next`, valid for a week. */
export function emailLinkPath(memberId: string, next = '/', now = new Date()) {
  const expires = Math.floor(now.getTime() / 1000) + EMAIL_LINK_DAYS * 86_400
  const query = new URLSearchParams({ m: memberId, e: String(expires), s: sign(memberId, expires), next })
  return `/api/auth/email-link?${query}`
}

/** True when the signature matches and the link has not expired. */
export function verifyEmailLink(memberId: string, expires: number, signature: string, now = new Date()) {
  if (!Number.isFinite(expires) || expires * 1000 < now.getTime()) return false
  const expected = Buffer.from(sign(memberId, expires))
  const given = Buffer.from(signature)
  return expected.length === given.length && timingSafeEqual(expected, given)
}
