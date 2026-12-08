import 'server-only'
import { and, eq, gt, sql } from 'drizzle-orm'
import { db } from '@/db'
import { notifications, settings } from '@/db/schema'

const HEARTBEAT_KEY = 'cron.lastRun'
/** The job runs every 5 minutes; this long without one means something is wrong. */
export const QUIET_MINUTES = 30

export type Heartbeat = { at: string; sent: string[] }

/** Called at the end of every scheduled run, including runs with nothing to send. */
export async function recordHeartbeat(log: string[], now = new Date()) {
  const value: Heartbeat = { at: now.toISOString(), sent: log.slice(0, 20) }
  await db.insert(settings).values({ key: HEARTBEAT_KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } })
}

export async function lastHeartbeat(): Promise<Heartbeat | null> {
  const [row] = await db.select().from(settings).where(eq(settings.key, HEARTBEAT_KEY))
  return (row?.value as Heartbeat | undefined) ?? null
}

/** The last run and how many minutes ago it was (null when the job has never reported in). */
export async function heartbeatStatus(now = new Date()) {
  const beat = await lastHeartbeat()
  const minutesAgo = beat ? Math.max(0, Math.round((now.getTime() - new Date(beat.at).getTime()) / 60_000)) : null
  return { beat, minutesAgo, running: minutesAgo != null && minutesAgo <= QUIET_MINUTES }
}

/** Plain-language problems an admin should know about before relying on reminders. */
export async function sendingProblems(now = new Date()): Promise<string[]> {
  const problems: string[] = []
  if (process.env.EMAILS_DISABLED === 'true') problems.push('All sending is switched off (the kill switch is on).')
  else if (process.env.EMAIL_TEST_MODE === 'true') problems.push('Email test mode is on: every email goes to the test address, not to members.')
  if (!process.env.RESEND_FROM_EMAIL) problems.push('Email is using the test sender, which only reaches the email account owner. Set a sender address on your own domain.')
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.status, 'failed'), gt(notifications.createdAt, new Date(now.getTime() - 24 * 3_600_000))))
  if (n > 0) problems.push(`${n} ${n === 1 ? 'message' : 'messages'} failed to send in the last 24 hours.`)
  if (process.env.VERCEL_ENV === 'production') {
    const beat = await lastHeartbeat()
    const minutes = beat ? Math.round((now.getTime() - new Date(beat.at).getTime()) / 60_000) : null
    if (minutes == null) problems.push('The scheduled job has not reported in yet, so reminders and permit alarms may not be running.')
    else if (minutes > QUIET_MINUTES) problems.push(`The scheduled job last ran ${minutes} minutes ago. Reminders and permit alarms are not going out.`)
  }
  return problems
}
