'use server'

import { headers } from 'next/headers'
import { memberOrThrow } from '@/server/session'
import { attempt } from '@/server/result'
import { recordTripMapStatus } from '@/server/trip-map'
import type { TripMapReport } from '@/lib/trip-map'

/** A phone telling the site what happened to its saved trip map, so admins can see who is ready. */
export async function reportTripMap(report: TripMapReport) {
  return attempt(async () => {
    const member = await memberOrThrow()
    await recordTripMapStatus(member.id, report, (await headers()).get('user-agent'))
  })
}
