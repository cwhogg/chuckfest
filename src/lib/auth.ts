import 'server-only'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { magicLink } from 'better-auth/plugins/magic-link'
import { nextCookies } from 'better-auth/next-js'
import { createAuthEndpoint, getSessionFromCtx, APIError } from 'better-auth/api'
import { setSessionCookie } from 'better-auth/cookies'
import * as z from 'zod'
import { and, eq, gt, sql } from 'drizzle-orm'
import { db } from '@/db'
import { auditLog, members, sessions, accounts, verifications, notifications } from '@/db/schema'
import { sendEmail } from '@/server/notify'
import { launchKeyMember, verifyEmailLink, verifyLaunchKey } from '@/server/links'
import { issueSignInCode, redeemSignInCode } from '@/server/sign-in-code'
import { magicLinkEmail } from '@/emails/magic-link'
import { emailLanding, safeNextPath, siteOrigin, trustedOrigins } from '@/lib/site-url'
import { deviceLabel } from '@/lib/device'
import { SESSION_LIFETIME } from '@/lib/session-life'

/**
 * Personal links: each member has a long-lived link (/api/auth/personal-link?token=…)
 * that signs them in on any device. Admins can reissue it, which invalidates the old one.
 */
const personalLink = () => ({
  id: 'personal-link',
  endpoints: {
    personalLinkSignIn: createAuthEndpoint(
      '/personal-link',
      { method: 'GET', query: z.object({ token: z.string().min(20), next: z.string().optional() }) },
      async (ctx) => {
        const user = await ctx.context.adapter.findOne<{ id: string; isActive: boolean }>({
          model: 'user',
          where: [{ field: 'personalLinkToken', value: ctx.query.token }],
        })
        if (!user || !user.isActive) throw ctx.redirect('/login?error=link')
        return signInAndRedirect(ctx, user.id, ctx.query.next)
      },
    ),
    // Links in emails: signed and good for a week (see src/server/links.ts).
    emailLinkSignIn: createAuthEndpoint(
      '/email-link',
      { method: 'GET', query: z.object({ m: z.string().min(1), e: z.string(), s: z.string().min(20), next: z.string().optional() }) },
      async (ctx) => {
        if (!verifyEmailLink(ctx.query.m, Number(ctx.query.e), ctx.query.s)) throw ctx.redirect('/login?error=expired')
        const user = await ctx.context.adapter.findOne<{ id: string; isActive: boolean }>({ model: 'user', where: [{ field: 'id', value: ctx.query.m }] })
        if (!user || !user.isActive) throw ctx.redirect('/login?error=expired')
        // Looked up before signing in, since signing in is itself recorded.
        const [earlier] = await db.select({ id: auditLog.id }).from(auditLog).where(and(eq(auditLog.memberId, user.id), eq(auditLog.action, 'auth.sign_in'))).limit(1)
        return signInAndRedirect(ctx, user.id, emailLanding(ctx.query.next, Boolean(earlier)))
      },
    ),
    // The Chuckfest icon on a phone's Home Screen opens this (see src/app/api/app-manifest). An
    // installed app does not share Safari's sign-in, so the icon carries the member's own key.
    appLaunch: createAuthEndpoint(
      '/app-launch',
      { method: 'GET', query: z.object({ k: z.string().min(20), next: z.string().optional() }) },
      async (ctx) => {
        const memberId = launchKeyMember(ctx.query.k)
        const [user] = memberId ? await db.select({ id: members.id, isActive: members.isActive, token: members.personalLinkToken }).from(members).where(eq(members.id, memberId)) : []
        if (!user?.isActive || !user.token || !verifyLaunchKey(ctx.query.k, user.id, user.token)) throw ctx.redirect('/login?error=link')
        // Already signed in on this phone as this member: just open the app, with no new session.
        const current = await getSessionFromCtx(ctx).catch(() => null)
        if (current?.user.id === user.id) throw ctx.redirect(safeNextPath(ctx.query.next))
        return signInAndRedirect(ctx, user.id, ctx.query.next)
      },
    ),
    // The code from a sign-in email, typed into the sign-in page (see src/server/sign-in-code.ts).
    // Every failure gets the same answer, so it says nothing about who is on the roster.
    codeSignIn: createAuthEndpoint(
      '/sign-in-code',
      { method: 'POST', body: z.object({ email: z.string().max(320), code: z.string().max(40) }) },
      async (ctx) => {
        const [user] = await db.select({ id: members.id, isActive: members.isActive }).from(members).where(eq(members.email, ctx.body.email.trim().toLowerCase()))
        if (!user?.isActive || !(await redeemSignInCode(user.id, ctx.body.code))) throw new APIError('BAD_REQUEST', { message: 'That code is not right, or it has expired.' })
        if (!(await signIn(ctx, user.id))) throw new APIError('INTERNAL_SERVER_ERROR')
        return ctx.json({ ok: true })
      },
    ),
  },
  rateLimit: [
    { pathMatcher: (p: string) => p.startsWith('/personal-link') || p.startsWith('/email-link') || p.startsWith('/app-launch'), window: 60, max: 20 },
    { pathMatcher: (p: string) => p.startsWith('/sign-in-code'), window: 60, max: 10 },
  ],
})

type LinkContext = Parameters<typeof setSessionCookie>[0]

/** Start a session for this member and set its cookie. False when the member cannot be found. */
async function signIn(ctx: LinkContext, userId: string): Promise<boolean> {
  const session = await ctx.context.internalAdapter.createSession(userId)
  if (!session) throw new APIError('INTERNAL_SERVER_ERROR')
  const fullUser = await ctx.context.internalAdapter.findUserById(userId)
  if (!fullUser) return false
  await setSessionCookie(ctx, { session, user: fullUser })
  return true
}

async function signInAndRedirect(ctx: LinkContext, userId: string, next: string | undefined): Promise<never> {
  if (!(await signIn(ctx, userId))) throw ctx.redirect('/login?error=link')
  throw ctx.redirect(safeNextPath(next))
}

/** At most this many sign-in emails per member in any 15 minutes. */
const MAGIC_LINKS_PER_WINDOW = 5

export const auth = betterAuth({
  appName: 'Chuckfest',
  baseURL: process.env.BETTER_AUTH_URL ?? siteOrigin(),
  trustedOrigins: trustedOrigins(),
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema: { user: members, session: sessions, account: accounts, verification: verifications },
  }),
  // People stay signed in: see src/lib/session-life.ts for how the session is kept alive.
  session: { expiresIn: SESSION_LIFETIME, updateAge: 60 * 60 * 24 },
  databaseHooks: {
    session: {
      create: {
        // Every sign-in, however it happened, goes in the activity log admins can read.
        after: async (session, context) => {
          try {
            const path = (context as { path?: string } | null)?.path ?? ''
            const method = path.includes('app-launch') ? 'the Home Screen app' : path.includes('sign-in-code') ? 'the code from a sign-in email' : path.includes('personal-link') ? 'a personal link' : path.includes('email-link') ? 'a link in an email' : path.includes('magic-link') ? 'a sign-in email' : ''
            await db.insert(auditLog).values({ memberId: session.userId, action: 'auth.sign_in', details: { method, device: deviceLabel(session.userAgent) } })
          } catch {
            // Never let logging stop someone signing in.
          }
        },
      },
    },
  },
  user: {
    additionalFields: {
      role: { type: 'string', input: false, defaultValue: 'member' },
      phone: { type: 'string', required: false, input: false },
      isActive: { type: 'boolean', input: false, defaultValue: true },
      personalLinkToken: { type: 'string', required: false, input: false, returned: false },
    },
  },
  plugins: [
    magicLink({
      disableSignUp: true,
      expiresIn: 60 * 30,
      sendMagicLink: async ({ email, url }) => {
        // Only people on the roster get an email; anyone else gets the same "check your email" and nothing is sent.
        const [member] = await db
          .select({ id: members.id, isActive: members.isActive })
          .from(members)
          .where(eq(members.email, email.trim().toLowerCase()))
        if (!member?.isActive) return
        const [{ n }] = await db
          .select({ n: sql<number>`count(*)::int` })
          .from(notifications)
          .where(and(eq(notifications.kind, 'magic_link'), eq(notifications.memberId, member.id), gt(notifications.createdAt, new Date(Date.now() - 15 * 60_000))))
        if (n >= MAGIC_LINKS_PER_WINDOW) return
        const message = magicLinkEmail(url, await issueSignInCode(member.id))
        await sendEmail({ kind: 'magic_link', dedupeKey: `magic_link:${email}:${url}`, memberId: member.id, to: email, ...message })
      },
    }),
    personalLink(),
    nextCookies(),
  ],
})

export type Session = typeof auth.$Infer.Session
