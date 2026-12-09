import 'server-only'
import { and, asc, eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { members, supplyBringing, supplyCategories, supplyItems, supplyNeeds, type SupplyKind } from '@/db/schema'
import { audit } from './trips'

export type SupplyCategory = typeof supplyCategories.$inferSelect

export const KIND_WORDS: Record<SupplyKind, { title: string; closet: string; item: string }> = {
  gear: { title: 'Shared gear', closet: 'gear closet', item: 'gear' },
  food: { title: 'Shared food', closet: 'pantry', item: 'food' },
}

export async function listCategories(kind: SupplyKind, { includeArchived = false } = {}) {
  const rows = await db.select().from(supplyCategories).where(eq(supplyCategories.kind, kind)).orderBy(asc(supplyCategories.position), asc(supplyCategories.name))
  return includeArchived ? rows : rows.filter((c) => !c.archived)
}

export type Bringing = { itemId: string; name: string; notes: string | null; memberId: string; memberName: string; quantity: number }

export type CategoryStatus = {
  category: SupplyCategory
  needed: number | null
  note: string | null
  bringing: Bringing[]
  total: number
  /** How many more are needed; 0 when covered or when no target is set. */
  short: number
  covered: boolean
}

/** Every category for one trip: the target, who is bringing what, and how many are still needed. */
export async function getSupplyBoard(kind: SupplyKind, tripId: string, opts: { includeArchived?: boolean } = {}): Promise<CategoryStatus[]> {
  const [categories, needs, bringing] = await Promise.all([
    listCategories(kind, opts),
    db.select().from(supplyNeeds).where(eq(supplyNeeds.tripYearId, tripId)),
    db
      .select({
        itemId: supplyItems.id,
        categoryId: supplyItems.categoryId,
        name: supplyItems.name,
        notes: supplyItems.notes,
        memberId: members.id,
        memberName: members.name,
        quantity: supplyBringing.quantity,
      })
      .from(supplyBringing)
      .innerJoin(supplyItems, eq(supplyItems.id, supplyBringing.itemId))
      .innerJoin(members, eq(members.id, supplyItems.memberId))
      .where(eq(supplyBringing.tripYearId, tripId))
      .orderBy(asc(members.name), asc(supplyItems.name)),
  ])
  return categories.map((category) => {
    const need = needs.find((n) => n.categoryId === category.id)
    const mine = bringing.filter((b) => b.categoryId === category.id)
    const total = mine.reduce((n, b) => n + b.quantity, 0)
    const needed = need?.needed ?? null
    const short = needed == null ? 0 : Math.max(0, needed - total)
    return { category, needed, note: need?.note ?? null, bringing: mine, total, short, covered: needed != null && total >= needed }
  })
}

/** "5 of 7 covered" for the Trip page; counts only categories that have a target. */
export function coverage(board: CategoryStatus[]) {
  const withTarget = board.filter((c) => c.needed != null && c.needed > 0)
  return { covered: withTarget.filter((c) => c.covered).length, total: withTarget.length, categories: board.length }
}

/** One member's saved items of a kind, with how many they are bringing on this trip (0 = not bringing). */
export async function getCloset(memberId: string, kind: SupplyKind, tripId: string) {
  const rows = await db
    .select({ item: supplyItems, categoryName: supplyCategories.name, archived: supplyCategories.archived, position: supplyCategories.position, quantity: supplyBringing.quantity })
    .from(supplyItems)
    .innerJoin(supplyCategories, eq(supplyCategories.id, supplyItems.categoryId))
    .leftJoin(supplyBringing, and(eq(supplyBringing.itemId, supplyItems.id), eq(supplyBringing.tripYearId, tripId)))
    .where(and(eq(supplyItems.memberId, memberId), eq(supplyCategories.kind, kind)))
    .orderBy(asc(supplyCategories.position), asc(supplyItems.name))
  return rows.filter((r) => !r.archived).map((r) => ({ ...r.item, categoryName: r.categoryName, bringing: r.quantity ?? 0 }))
}

const cleanQty = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(99, Math.round(n))) : 0)

async function ownItem(memberId: string, itemId: string) {
  const [item] = await db.select().from(supplyItems).where(and(eq(supplyItems.id, itemId), eq(supplyItems.memberId, memberId)))
  if (!item) throw new Error('That item no longer exists.')
  return item
}

/** Add an item to a member's closet and mark it as coming on this trip. */
export async function addItem(
  actorId: string,
  memberId: string,
  tripId: string,
  input: { categoryId: string; name: string; quantity?: number; notes?: string | null; bring?: boolean },
) {
  const name = input.name.trim().slice(0, 100)
  if (!name) throw new Error('Name the item.')
  const [category] = await db.select().from(supplyCategories).where(eq(supplyCategories.id, input.categoryId))
  if (!category || category.archived) throw new Error('Pick a category.')
  const quantity = Math.max(1, cleanQty(input.quantity ?? 1))
  const [item] = await db
    .insert(supplyItems)
    .values({ memberId, categoryId: category.id, name, defaultQuantity: quantity, notes: input.notes?.trim().slice(0, 200) || null })
    .returning()
  if (input.bring !== false) await db.insert(supplyBringing).values({ tripYearId: tripId, itemId: item.id, quantity })
  await audit(actorId, 'supplies.add', { kind: category.kind, name, ...(actorId === memberId ? {} : { for: memberId }) })
  return item
}

export async function updateItem(actorId: string, memberId: string, itemId: string, patch: { name: string; categoryId: string; defaultQuantity: number; notes: string | null }) {
  const item = await ownItem(memberId, itemId)
  const name = patch.name.trim().slice(0, 100)
  if (!name) throw new Error('Name the item.')
  const [category] = await db.select().from(supplyCategories).where(eq(supplyCategories.id, patch.categoryId))
  if (!category) throw new Error('Pick a category.')
  await db
    .update(supplyItems)
    .set({ name, categoryId: category.id, defaultQuantity: Math.max(1, cleanQty(patch.defaultQuantity)), notes: patch.notes?.trim().slice(0, 200) || null })
    .where(eq(supplyItems.id, item.id))
  await audit(actorId, 'supplies.edit', { kind: category.kind, name, ...(actorId === memberId ? {} : { for: memberId }) })
}

export async function removeItem(actorId: string, memberId: string, itemId: string) {
  const item = await ownItem(memberId, itemId)
  await db.delete(supplyItems).where(eq(supplyItems.id, item.id))
  await audit(actorId, 'supplies.remove', { name: item.name, ...(actorId === memberId ? {} : { for: memberId }) })
}

/** Bring `quantity` of an item on this trip; 0 means not bringing it. */
export async function setBringing(actorId: string, memberId: string, tripId: string, itemId: string, quantity: number) {
  const item = await ownItem(memberId, itemId)
  const n = cleanQty(quantity)
  if (n <= 0) await db.delete(supplyBringing).where(and(eq(supplyBringing.tripYearId, tripId), eq(supplyBringing.itemId, item.id)))
  else
    await db
      .insert(supplyBringing)
      .values({ tripYearId: tripId, itemId: item.id, quantity: n })
      .onConflictDoUpdate({ target: [supplyBringing.tripYearId, supplyBringing.itemId], set: { quantity: n, updatedAt: new Date() } })
  await audit(actorId, 'supplies.bring', { name: item.name, quantity: n, ...(actorId === memberId ? {} : { for: memberId }) })
}

// --- Admin: categories and targets ----------------------------------------

export async function saveCategory(actorId: string, kind: SupplyKind, id: string | null, input: { name: string; unit?: string | null }) {
  const name = input.name.trim().slice(0, 60)
  const unit = input.unit?.trim().slice(0, 20) || null
  if (!name) throw new Error('Name the category.')
  if (id) await db.update(supplyCategories).set({ name, unit }).where(and(eq(supplyCategories.id, id), eq(supplyCategories.kind, kind)))
  else {
    const [{ next }] = await db.select({ next: sql<number>`coalesce(max(${supplyCategories.position}), -1)::int + 1` }).from(supplyCategories).where(eq(supplyCategories.kind, kind))
    await db.insert(supplyCategories).values({ kind, name, unit, position: next })
  }
  await audit(actorId, 'supplies.category', { kind, name })
}

export async function setCategoryArchived(actorId: string, id: string, archived: boolean) {
  const [row] = await db.update(supplyCategories).set({ archived }).where(eq(supplyCategories.id, id)).returning()
  if (row) await audit(actorId, 'supplies.category', { kind: row.kind, name: row.name, archived })
}

/** Move a category one place up or down in its list. */
export async function moveCategory(actorId: string, id: string, by: -1 | 1) {
  const [row] = await db.select().from(supplyCategories).where(eq(supplyCategories.id, id))
  if (!row) return
  const all = await listCategories(row.kind, { includeArchived: true })
  const from = all.findIndex((c) => c.id === id)
  const to = from + by
  if (to < 0 || to >= all.length) return
  const order = [...all]
  order.splice(to, 0, order.splice(from, 1)[0])
  for (const [position, c] of order.entries()) {
    if (c.position !== position) await db.update(supplyCategories).set({ position }).where(eq(supplyCategories.id, c.id))
  }
  await audit(actorId, 'supplies.category', { kind: row.kind, name: row.name, moved: by })
}

/** The target for a category on one trip. A null `needed` means no target. */
export async function setNeed(actorId: string, tripId: string, categoryId: string, needed: number | null, note: string | null) {
  const n = needed == null || !Number.isFinite(needed) ? null : Math.max(0, Math.min(999, Math.round(needed)))
  const text = note?.trim().slice(0, 200) || null
  await db
    .insert(supplyNeeds)
    .values({ tripYearId: tripId, categoryId, needed: n, note: text })
    .onConflictDoUpdate({ target: [supplyNeeds.tripYearId, supplyNeeds.categoryId], set: { needed: n, note: text } })
  await audit(actorId, 'supplies.need', { categoryId, needed: n })
}
