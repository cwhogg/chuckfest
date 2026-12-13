import { beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { freshDb, seedMember } from './db'
import type { Db } from '@/db'
import { verifications } from '@/db/schema'
import { magicLinkEmail } from '@/emails/magic-link'
import { SIGN_IN_CODE_TRIES, cleanSignInCode } from '@/lib/sign-in-code'
import { trySignInCode } from '@/lib/sign-in-request'
import { issueSignInCode, redeemSignInCode } from '@/server/sign-in-code'

let db: Db
beforeEach(async () => {
  db = await freshDb()
})

/** A six-digit code that is certainly not `code`. */
const other = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0')

describe('the code in a sign-in email', () => {
  it('is six digits, and reads the same however it is typed', async () => {
    const member = await seedMember(db)
    const code = await issueSignInCode(member.id)
    expect(code).toMatch(/^\d{6}$/)
    expect(cleanSignInCode(` ${code.slice(0, 3)} ${code.slice(3)} `)).toBe(code)
    expect(cleanSignInCode(`${code.slice(0, 3)}-${code.slice(3)}`)).toBe(code)
    for (const bad of ['', '12345', '1234567', 'abc123', '12 34 5x']) expect(cleanSignInCode(bad)).toBeNull()
  })

  it('signs the member in once, and only that member', async () => {
    const member = await seedMember(db)
    const someoneElse = await seedMember(db)
    const code = await issueSignInCode(member.id)
    expect(await redeemSignInCode(someoneElse.id, code)).toBe(false)
    expect(await redeemSignInCode(member.id, `${code.slice(0, 3)} ${code.slice(3)}`)).toBe(true)
    expect(await redeemSignInCode(member.id, code)).toBe(false)
  })

  it('is never stored as typed', async () => {
    const member = await seedMember(db)
    const code = await issueSignInCode(member.id)
    const rows = await db.select().from(verifications).where(eq(verifications.identifier, `sign-in-code:${member.id}`))
    expect(rows).toHaveLength(1)
    expect(rows[0].value).not.toContain(code)
  })

  it('stops working after 30 minutes', async () => {
    const member = await seedMember(db)
    const sent = new Date('2026-12-13T18:00:00Z')
    const code = await issueSignInCode(member.id, sent)
    expect(await redeemSignInCode(member.id, code, new Date('2026-12-13T18:31:00Z'))).toBe(false)
    expect(await redeemSignInCode(member.id, code, new Date('2026-12-13T18:29:00Z'))).toBe(true)
  })

  it('is replaced by the code in a newer email', async () => {
    const member = await seedMember(db)
    const first = await issueSignInCode(member.id)
    let second = await issueSignInCode(member.id)
    while (second === first) second = await issueSignInCode(member.id)
    expect(await redeemSignInCode(member.id, first)).toBe(false)
    expect(await redeemSignInCode(member.id, second)).toBe(true)
  })

  it('stops working after five wrong guesses, so it cannot be guessed', async () => {
    const member = await seedMember(db)
    const code = await issueSignInCode(member.id)
    for (let i = 0; i < SIGN_IN_CODE_TRIES; i++) expect(await redeemSignInCode(member.id, other(code))).toBe(false)
    expect(await redeemSignInCode(member.id, code)).toBe(false)
  })

  it('still works after a few wrong guesses', async () => {
    const member = await seedMember(db)
    const code = await issueSignInCode(member.id)
    for (let i = 0; i < SIGN_IN_CODE_TRIES - 1; i++) expect(await redeemSignInCode(member.id, other(code))).toBe(false)
    expect(await redeemSignInCode(member.id, code)).toBe(true)
  })

  it('gives guesses made at the same moment no extra tries', async () => {
    const member = await seedMember(db)
    const code = await issueSignInCode(member.id)
    await Promise.all(Array.from({ length: 40 }, () => redeemSignInCode(member.id, other(code))))
    const [row] = await db.select().from(verifications).where(eq(verifications.identifier, `sign-in-code:${member.id}`))
    // Either the code is spent, or no more than five guesses were counted.
    if (row) expect(Number(row.value.split(':').pop())).toBeLessThanOrEqual(SIGN_IN_CODE_TRIES)
  })

  it('is in the email, in the subject and both versions of the message', () => {
    const email = magicLinkEmail('https://example.com/in', '048213')
    expect(email.subject).toBe('Your Chuckfest sign-in link (code 048213)')
    expect(email.html).toContain('>048213<')
    expect(email.html.indexOf('048213')).toBeGreaterThan(email.html.indexOf('https://example.com/in'))
    expect(email.text).toContain('048213')
  })
})

describe('typing the code into the sign-in page', () => {
  it('tells a wrong code from being asked to slow down from not getting through', async () => {
    expect(await trySignInCode(async () => ({ error: null }))).toBe('ok')
    expect(await trySignInCode(async () => ({ error: { status: 400 } }))).toBe('wrong')
    expect(await trySignInCode(async () => ({ error: { status: 429 } }))).toBe('wait')
    expect(await trySignInCode(async () => ({ error: { status: 500 } }))).toBe('error')
    expect(await trySignInCode(() => Promise.reject(new Error('offline')))).toBe('error')
    expect(await trySignInCode(() => new Promise(() => {}), 10)).toBe('error')
  })
})
