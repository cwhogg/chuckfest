import 'server-only'
import { db } from '@/db'
import { EVENT_KINDS, events, type EventKind } from '@/db/schema'
import { AUTOMATED, deviceLabel } from '@/lib/device'
import { MAX_BATCH, MAX_LABEL } from '@/lib/track'

/**
 * Store a batch of events sent by a member's browser. Everything is checked: only known kinds,
 * a path on this site, and short labels. Events from a scripted browser (a test) are dropped.
 * Returns how many were stored.
 */
export async function recordEvents(memberId: string, userAgent: string | null | undefined, input: unknown): Promise<number> {
  const device = deviceLabel(userAgent)
  if (device === AUTOMATED) return 0
  const list = Array.isArray((input as { events?: unknown })?.events) ? ((input as { events: unknown[] }).events as unknown[]) : []
  const now = Date.now()
  const rows = list
    .slice(0, MAX_BATCH)
    .map((raw) => {
      const e = raw as { kind?: unknown; path?: unknown; label?: unknown; ago?: unknown }
      if (typeof e?.kind !== 'string' || !EVENT_KINDS.includes(e.kind as EventKind)) return null
      if (typeof e.path !== 'string' || !e.path.startsWith('/') || e.path.startsWith('//')) return null
      const path = e.path.split(/[?#]/)[0].slice(0, 200)
      const label = typeof e.label === 'string' ? e.label.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL) : ''
      // "ago" is how long before sending it happened, by the browser's own clock: a few seconds at most.
      const ago = typeof e.ago === 'number' && Number.isFinite(e.ago) ? Math.max(0, Math.min(e.ago, 120_000)) : 0
      return { memberId, kind: e.kind as EventKind, path, label: label || null, device, createdAt: new Date(now - ago) }
    })
    .filter((r): r is NonNullable<typeof r> => r !== null)
  if (rows.length) await db.insert(events).values(rows)
  return rows.length
}
