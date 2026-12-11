import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { auditLog, notifications } from '@/db/schema'
import { AUTOMATED, deviceLabel } from '@/lib/device'

/**
 * Record that an email was opened: once per email, in the activity log, under the member it
 * was sent to. An id that is not one of our emails is ignored. Returns true when recorded.
 */
export async function recordEmailOpen(notificationId: string, userAgent?: string | null): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(notificationId)) return false
  const [mail] = await db.select().from(notifications).where(and(eq(notifications.id, notificationId), eq(notifications.channel, 'email')))
  if (!mail?.memberId) return false
  const [already] = await db
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(and(eq(auditLog.action, 'email.open'), sql`${auditLog.details}->>'notificationId' = ${notificationId}`))
    .limit(1)
  if (already) return false
  // A scripted fetch (a test of the site) is kept out of the Activity feed like any other test.
  const scripted = deviceLabel(userAgent) === AUTOMATED
  await db.insert(auditLog).values({
    memberId: mail.memberId,
    action: 'email.open',
    details: {
      notificationId,
      subject: mail.subject ?? '',
      kind: mail.kind,
      // How long after sending the image was loaded: within moments means the mail service, not the person.
      secondsAfterSend: Math.max(0, Math.round((Date.now() - mail.createdAt.getTime()) / 1000)),
      ...(scripted ? { automated: true } : {}),
    },
  })
  return true
}
