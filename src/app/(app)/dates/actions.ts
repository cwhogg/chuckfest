'use server'

import { revalidatePath } from 'next/cache'
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { dateOptions, DATE_RESPONSES, type DateResponse } from '@/db/schema'
import { adminOrThrow, memberOrThrow } from '@/server/session'
import { attempt } from '@/server/result'
import { audit, getActiveTrip, lockDates, setDateNote, setDateResponse, unlockDates } from '@/server/trips'
import { refreshPermitWindows } from '@/server/permits'

export async function respondToDate(dateOptionId: string, status: DateResponse) {
  return attempt(async () => {
    const member = await memberOrThrow()
    if (!DATE_RESPONSES.includes(status)) throw new Error('Unknown answer')
    const trip = await getActiveTrip()
    const [option] = await db
      .select({ id: dateOptions.id, startDate: dateOptions.startDate, endDate: dateOptions.endDate })
      .from(dateOptions)
      .where(and(eq(dateOptions.id, dateOptionId), eq(dateOptions.tripYearId, trip?.id ?? '')))
    if (!option) throw new Error('That date option no longer exists')
    if (trip?.startDate) throw new Error('Dates are already locked')
    await setDateResponse(member.id, dateOptionId, status)
    // A second, permanent record of every answer, so none can be lost and admins can see who answered when.
    await audit(member.id, 'dates.answer', { startDate: option.startDate, endDate: option.endDate, status })
    revalidatePath('/dates')
    revalidatePath('/')
  })
}

/** Add, change or clear (empty text) the note that goes with this member's answer for one date option. */
export async function noteOnDate(dateOptionId: string, note: string) {
  return attempt(async () => {
    const member = await memberOrThrow()
    const trip = await getActiveTrip()
    const [option] = await db
      .select({ id: dateOptions.id, startDate: dateOptions.startDate, endDate: dateOptions.endDate })
      .from(dateOptions)
      .where(and(eq(dateOptions.id, dateOptionId), eq(dateOptions.tripYearId, trip?.id ?? '')))
    if (!option) throw new Error('That date option no longer exists')
    if (trip?.startDate) throw new Error('Dates are already locked')
    const stored = await setDateNote(member.id, dateOptionId, String(note ?? ''))
    // The words go in the permanent record too, so a note cannot be lost.
    await audit(member.id, 'dates.note', { startDate: option.startDate, endDate: option.endDate, ...(stored ? { text: stored } : { cleared: true }) })
    revalidatePath('/dates')
    revalidatePath('/')
    return stored
  })
}

export async function lockDateOption(dateOptionId: string) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const trip = await getActiveTrip()
    if (!trip) throw new Error('No active trip')
    await lockDates(admin.id, trip.id, dateOptionId)
    await refreshPermitWindows(admin.id, trip.id)
    revalidatePath('/', 'layout')
  })
}

export async function unlockTripDates() {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const trip = await getActiveTrip()
    if (!trip) throw new Error('No active trip')
    await unlockDates(admin.id, trip.id)
    revalidatePath('/', 'layout')
  })
}
