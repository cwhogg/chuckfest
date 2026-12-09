import 'server-only'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { doseProducts, doses, members, settings } from '@/db/schema'
import { roundToStep, tpeFor } from '@/lib/dose'
import { audit } from './trips'

export type DoseProduct = typeof doseProducts.$inferSelect
export type ProductInput = { name: string; unit: string; step: number; psilocybinMg: number; psilocinMg: number }

const NOTES_KEY = 'dose.notes'

export async function listProducts(tripId: string) {
  return db.select().from(doseProducts).where(eq(doseProducts.tripYearId, tripId)).orderBy(asc(doseProducts.createdAt))
}

function checkProduct(input: ProductInput): ProductInput {
  const name = input.name.trim().slice(0, 60)
  const unit = input.unit.trim().slice(0, 20) || 'g'
  if (!name) throw new Error('Name the product.')
  if (!(input.step > 0) || input.step > 10) throw new Error('The step must be more than 0, such as 0.1 for grams or 1 for gummies.')
  if (!(input.psilocybinMg >= 0) || !(input.psilocinMg >= 0)) throw new Error('Enter the psilocybin and psilocin in mg per unit.')
  if (input.psilocybinMg + input.psilocinMg <= 0) throw new Error('Enter the strength: psilocybin or psilocin must be more than 0.')
  if (input.psilocybinMg > 500 || input.psilocinMg > 500) throw new Error('That strength is too high to be mg per unit. Check the numbers.')
  return { name, unit, step: input.step, psilocybinMg: input.psilocybinMg, psilocinMg: input.psilocinMg }
}

/** Add a product, or change one. Doses already picked from it are worked out again. */
export async function saveProduct(actorId: string, trip: { id: string; year: number }, id: string | null, input: ProductInput) {
  const clean = checkProduct(input)
  if (!id) {
    await db.insert(doseProducts).values({ ...clean, tripYearId: trip.id })
  } else {
    const [row] = await db.update(doseProducts).set(clean).where(and(eq(doseProducts.id, id), eq(doseProducts.tripYearId, trip.id))).returning()
    if (!row) throw new Error('That product no longer exists.')
    const picked = await db.select().from(doses).where(and(eq(doses.year, trip.year), eq(doses.productId, id)))
    for (const d of picked) {
      if (d.amount == null) continue
      await db
        .update(doses)
        .set({ productName: row.name, unit: row.unit, tpeMg: tpeFor(d.amount, row) })
        .where(and(eq(doses.year, d.year), eq(doses.memberId, d.memberId)))
    }
  }
  await audit(actorId, 'dose.product', { name: clean.name })
}

export async function removeProduct(actorId: string, tripId: string, id: string) {
  const [gone] = await db.delete(doseProducts).where(and(eq(doseProducts.id, id), eq(doseProducts.tripYearId, tripId))).returning()
  if (gone) await audit(actorId, 'dose.product_remove', { name: gone.name })
}

/**
 * Set one person's dose for the trip's year: a product and an amount, or null to clear it.
 * The amounts are not written to the activity log, only that a dose plan changed.
 */
export async function setDose(actorId: string, trip: { id: string; year: number }, memberId: string, pick: { productId: string; amount: number } | null) {
  if (!pick) {
    await db.delete(doses).where(and(eq(doses.year, trip.year), eq(doses.memberId, memberId)))
  } else {
    const [product] = await db.select().from(doseProducts).where(and(eq(doseProducts.id, pick.productId), eq(doseProducts.tripYearId, trip.id)))
    if (!product) throw new Error('Pick a product from the list.')
    const amount = roundToStep(pick.amount, product.step)
    if (!(amount > 0)) throw new Error('Enter an amount more than 0.')
    if (amount > 1000) throw new Error('That amount is too large. Check the number.')
    const values = { productId: product.id, productName: product.name, unit: product.unit, amount, tpeMg: tpeFor(amount, product), updatedById: actorId }
    await db
      .insert(doses)
      .values({ ...values, year: trip.year, memberId })
      .onConflictDoUpdate({ target: [doses.year, doses.memberId], set: { ...values, updatedAt: new Date() } })
  }
  await audit(actorId, 'dose.set', actorId === memberId ? { cleared: !pick } : { for: memberId, cleared: !pick })
}

export type DoseRow = {
  memberId: string
  name: string
  current: { productId: string | null; productName: string | null; unit: string | null; amount: number | null; tpeMg: number } | null
  lastYear: { tpeMg: number } | null
}

/** Everyone's dose for a year beside last year's, and the total of each product to pack. */
export async function getDoseBoard(trip: { id: string; year: number }) {
  const [people, rows, products] = await Promise.all([
    db.select({ id: members.id, name: members.name }).from(members).where(eq(members.isActive, true)).orderBy(asc(members.name)),
    db.select().from(doses).where(inArray(doses.year, [trip.year, trip.year - 1])),
    listProducts(trip.id),
  ])
  const board: DoseRow[] = people.map((m) => {
    const now = rows.find((d) => d.memberId === m.id && d.year === trip.year)
    const before = rows.find((d) => d.memberId === m.id && d.year === trip.year - 1)
    return {
      memberId: m.id,
      name: m.name,
      current: now ? { productId: now.productId, productName: now.productName, unit: now.unit, amount: now.amount, tpeMg: now.tpeMg } : null,
      lastYear: before ? { tpeMg: before.tpeMg } : null,
    }
  })
  const totals = products
    .map((p) => {
      const picked = board.filter((r) => r.current?.productId === p.id)
      return { productId: p.id, name: p.name, unit: p.unit, amount: Number(picked.reduce((n, r) => n + (r.current?.amount ?? 0), 0).toFixed(4)), people: picked.length }
    })
    .filter((t) => t.people > 0)
  return { board, totals, products, picked: board.filter((r) => r.current).length }
}

export async function getDoseNotes(): Promise<string> {
  const [row] = await db.select().from(settings).where(eq(settings.key, NOTES_KEY))
  return typeof row?.value === 'string' ? row.value : ''
}

export async function setDoseNotes(actorId: string, text: string) {
  const value = text.trim().slice(0, 2000)
  await db.insert(settings).values({ key: NOTES_KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } })
  await audit(actorId, 'dose.notes', {})
}
