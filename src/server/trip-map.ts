import 'server-only'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { auditLog, members, settings } from '@/db/schema'
import { planDownload, planProblem } from '@/lib/offline-map'
import { TRIP_MAP_ACTIONS, type TripMap, type TripMapAudience, type TripMapReport } from '@/lib/trip-map'
import { deviceLabel } from '@/lib/device'
import type { Bbox } from '@/lib/geo'
import { newToken } from '@/lib/tokens'
import { launchKey } from './links'
import { audit } from './trips'

/**
 * The trip map: one area the admins choose for a trip, which every member saves to their phone
 * with a single button. It lives in the settings table, one entry per trip.
 */
const areaKey = (tripId: string) => `tripMap:${tripId}`
const AUDIENCE_KEY = 'tripMap.audience'

const isBbox = (v: unknown): v is Bbox =>
  Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) && v[0] < v[2] && v[1] < v[3] && v[0] >= -180 && v[2] <= 180 && v[1] >= -85 && v[3] <= 85

export async function getTripMap(tripId: string): Promise<TripMap | null> {
  const [row] = await db.select().from(settings).where(eq(settings.key, areaKey(tripId)))
  const value = row?.value as Partial<TripMap> | undefined
  if (!value || !isBbox(value.bbox)) return null
  return { tripId, bbox: value.bbox, name: String(value.name ?? 'Trip map'), version: Number(value.version) || 1 }
}

/** Set, or replace, the area everyone saves. Each change gets a new version, so phones holding the old one are told. */
export async function setTripMap(actorId: string, tripId: string, bbox: unknown, name: string): Promise<TripMap> {
  if (!isBbox(bbox)) throw new Error('That is not a map area.')
  const problem = planProblem(planDownload(bbox))
  if (problem) throw new Error('That area is too large for one download (the limit is about 22 miles across). Zoom in and try again.')
  const previous = await getTripMap(tripId)
  const next: TripMap = { tripId, bbox: bbox.map((n) => Math.round(n * 1e5) / 1e5) as Bbox, name: name.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Trip map', version: (previous?.version ?? 0) + 1 }
  const value = { bbox: next.bbox, name: next.name, version: next.version }
  await db.insert(settings).values({ key: areaKey(tripId), value }).onConflictDoUpdate({ target: settings.key, set: { value } })
  await audit(actorId, 'map.trip_area', { tripId, name: next.name, version: next.version })
  return next
}

export async function clearTripMap(actorId: string, tripId: string) {
  await db.delete(settings).where(eq(settings.key, areaKey(tripId)))
  await audit(actorId, 'map.trip_area', { tripId, removed: true })
}

/** Who gets the download button on the Map tab: only admins while it is being tried out, or everyone. */
export async function tripMapAudience(): Promise<TripMapAudience> {
  const [row] = await db.select().from(settings).where(eq(settings.key, AUDIENCE_KEY))
  return row?.value === 'everyone' ? 'everyone' : 'admins'
}

export async function setTripMapAudience(actorId: string, audience: TripMapAudience) {
  const value = audience === 'everyone' ? 'everyone' : 'admins'
  await db.insert(settings).values({ key: AUDIENCE_KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } })
  await audit(actorId, 'map.audience', { audience: value })
}

/** A phone reporting what happened to its saved map, so admins can see who is ready. */
export async function recordTripMapStatus(memberId: string, report: TripMapReport, userAgent: string | null) {
  if (!TRIP_MAP_ACTIONS.includes(report.status)) throw new Error('Unknown status')
  await audit(memberId, `map.${report.status}`, {
    tripId: String(report.tripId ?? ''),
    version: Number(report.version) || 0,
    bytes: Math.max(0, Math.round(Number(report.bytes) || 0)),
    installed: Boolean(report.installed),
    device: deviceLabel(userAgent),
  })
}

export type Readiness = { memberId: string; name: string; status: 'saved' | 'missing' | 'removed'; provenOffline: boolean; installed: boolean; device: string; at: Date }

/** For each member who has ever saved this trip's map: where their phone stands now, newest first. */
export async function tripMapReadiness(tripId: string): Promise<Readiness[]> {
  const rows = await db
    .select({ memberId: auditLog.memberId, action: auditLog.action, details: auditLog.details, at: auditLog.createdAt, name: members.name })
    .from(auditLog)
    .innerJoin(members, eq(members.id, auditLog.memberId))
    .where(and(inArray(auditLog.action, TRIP_MAP_ACTIONS.map((s) => `map.${s}`)), eq(members.isActive, true)))
    .orderBy(desc(auditLog.createdAt))
    .limit(2000)
  // Rows arrive newest first: the first save, loss or removal seen is where the phone stands now,
  // and an offline check counts only if it came after that (so, earlier in this list).
  const byMember = new Map<string, Partial<Readiness> & { settled: boolean; provenOffline: boolean }>()
  for (const r of rows) {
    const d = (r.details ?? {}) as Record<string, unknown>
    if (!r.memberId || d.tripId !== tripId || d.automated) continue
    const entry = byMember.get(r.memberId) ?? { settled: false, provenOffline: false }
    byMember.set(r.memberId, entry)
    if (entry.settled) continue
    const status = r.action.slice('map.'.length)
    if (status === 'offline_ok') entry.provenOffline = true
    else Object.assign(entry, { settled: true, memberId: r.memberId, name: r.name, status, installed: Boolean(d.installed), device: String(d.device ?? ''), at: r.at })
  }
  const settled = [...byMember.values()].filter((e) => e.settled).map((e) => ({ ...e, provenOffline: e.provenOffline && e.status === 'saved' }) as unknown as Readiness)
  return settled.sort((a, b) => a.name.localeCompare(b.name))
}

/** The key for a member's Home Screen icon (see links.ts). Members without a personal link yet are given one. */
export async function launchKeyFor(memberId: string): Promise<string> {
  const [row] = await db.select({ token: members.personalLinkToken }).from(members).where(eq(members.id, memberId))
  let token = row?.token
  if (!token) {
    token = newToken()
    await db.update(members).set({ personalLinkToken: token }).where(eq(members.id, memberId))
  }
  return launchKey(memberId, token)
}
