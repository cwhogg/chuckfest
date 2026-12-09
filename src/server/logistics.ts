import 'server-only'
import { and, asc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { members, rideRiders, rides } from '@/db/schema'

// ---------------------------------------------------------------------------
// Rides
// ---------------------------------------------------------------------------

export async function listRides(tripId: string) {
  const all = await db
    .select({ ride: rides, driverName: members.name })
    .from(rides)
    .innerJoin(members, eq(members.id, rides.driverId))
    .where(eq(rides.tripYearId, tripId))
    .orderBy(asc(rides.createdAt))
  const riders = await db
    .select({ rideId: rideRiders.rideId, memberId: rideRiders.memberId, name: members.name })
    .from(rideRiders)
    .innerJoin(members, eq(members.id, rideRiders.memberId))
    .innerJoin(rides, eq(rides.id, rideRiders.rideId))
    .where(eq(rides.tripYearId, tripId))
  return all.map(({ ride, driverName }) => {
    const r = riders.filter((x) => x.rideId === ride.id)
    return { ...ride, driverName, riders: r, seatsLeft: ride.seats - r.length }
  })
}

export async function offerRide(memberId: string, tripId: string, input: { seats: number; departureCity?: string | null; departureTime?: string | null; notes?: string | null }) {
  if (!Number.isInteger(input.seats) || input.seats < 1 || input.seats > 8) throw new Error('Seats must be between 1 and 8')
  const [existing] = await db.select().from(rides).where(and(eq(rides.tripYearId, tripId), eq(rides.driverId, memberId)))
  const values = { seats: input.seats, departureCity: input.departureCity?.trim() || null, departureTime: input.departureTime?.trim() || null, notes: input.notes?.trim() || null }
  if (existing) await db.update(rides).set(values).where(eq(rides.id, existing.id))
  else await db.insert(rides).values({ ...values, tripYearId: tripId, driverId: memberId })
}

export async function cancelRide(memberId: string, rideId: string) {
  await db.delete(rides).where(and(eq(rides.id, rideId), eq(rides.driverId, memberId)))
}

/** Take a seat (leaving any other car first), or leave this one. */
export async function setRiding(memberId: string, tripId: string, rideId: string, on: boolean) {
  const all = await listRides(tripId)
  const ride = all.find((r) => r.id === rideId)
  if (!ride) throw new Error('That ride no longer exists')
  if (!on) {
    await db.delete(rideRiders).where(and(eq(rideRiders.rideId, rideId), eq(rideRiders.memberId, memberId)))
    return
  }
  if (ride.driverId === memberId) throw new Error("You're driving this car")
  if (ride.seatsLeft <= 0 && !ride.riders.some((r) => r.memberId === memberId)) throw new Error('That car is full')
  for (const r of all) {
    if (r.riders.some((x) => x.memberId === memberId)) {
      await db.delete(rideRiders).where(and(eq(rideRiders.rideId, r.id), eq(rideRiders.memberId, memberId)))
    }
  }
  await db.insert(rideRiders).values({ rideId, memberId })
}
