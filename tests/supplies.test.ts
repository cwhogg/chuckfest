import { beforeEach, describe, expect, it, vi } from 'vitest'

type Who = { id: string; name: string; email: string; role: 'admin' | 'member' }
let current: Who | null = null
vi.mock('@/server/session', () => ({
  memberOrThrow: async () => {
    if (!current) throw new Error('Not signed in')
    return current
  },
  adminOrThrow: async () => {
    if (!current) throw new Error('Not signed in')
    if (current.role !== 'admin') throw new Error('Admins only')
    return current
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

import { eq } from 'drizzle-orm'
import { freshDb, seedMember } from './db'
import type { Db } from '@/db'
import { tripYears } from '@/db/schema'
import { createTrip } from '@/server/trips'
import { coverage, getCloset, getSupplyBoard, listCategories } from '@/server/supplies'
import { addSupply, archiveSupplyCategory, bringSupply, moveSupplyCategory, removeSupply, saveSupplyCategory, saveSupplyNeed } from '@/app/(app)/trip/bring-actions'

const form = (fields: Record<string, string>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

let db: Db
let admin: Who
let ann: Who
let bob: Who
let tripId: string
const as = (who: Who | null) => {
  current = who
}
const cat = async (kind: 'gear' | 'food', name: string) => (await listCategories(kind, { includeArchived: true })).find((c) => c.name === name)!
const status = async (kind: 'gear' | 'food', name: string) => (await getSupplyBoard(kind, tripId)).find((c) => c.category.name === name)!

beforeEach(async () => {
  db = await freshDb()
  const who = async (name: string, role: 'admin' | 'member'): Promise<Who> => {
    const m = await seedMember(db, { name, role })
    return { id: m.id, name: m.name, email: m.email, role }
  }
  admin = await who('Admin', 'admin')
  ann = await who('Ann', 'member')
  bob = await who('Bob', 'member')
  tripId = (await createTrip(admin.id, 2027)).id
  as(admin)
})

describe('shared gear and food', () => {
  it('starts with the default categories', async () => {
    expect((await listCategories('gear')).map((c) => c.name)).toEqual(['Water Filter', 'Stove', 'Fuel Can', 'Table', 'Cookware', 'Games', 'Bear Can'])
    expect((await listCategories('food')).map((c) => c.name)).toEqual(['Salami', 'Cheese'])
  })

  it('adds up what people are bringing against the target', async () => {
    const fuel = await cat('gear', 'Fuel Can')
    await saveSupplyNeed(fuel.id, form({ needed: '3', note: "3x 8oz cans; spare 4oz doesn't hurt" }))
    expect(await status('gear', 'Fuel Can')).toMatchObject({ needed: 3, total: 0, short: 3, covered: false, note: "3x 8oz cans; spare 4oz doesn't hurt" })

    as(ann)
    expect(await addSupply(null, form({ categoryId: fuel.id, name: '8 oz IsoPro', quantity: '2' }))).toMatchObject({ ok: true })
    expect(await status('gear', 'Fuel Can')).toMatchObject({ total: 2, short: 1, covered: false })
    as(bob)
    await addSupply(null, form({ categoryId: fuel.id, name: '8 oz can', quantity: '1', notes: 'half full' }))
    const s = await status('gear', 'Fuel Can')
    expect(s).toMatchObject({ total: 3, short: 0, covered: true })
    expect(s.bringing.map((b) => [b.memberName, b.name, b.quantity, b.notes])).toEqual([
      ['Ann', '8 oz IsoPro', 2, null],
      ['Bob', '8 oz can', 1, 'half full'],
    ])
    expect(coverage(await getSupplyBoard('gear', tripId))).toEqual({ covered: 1, total: 1, categories: 7 })
  })

  it('bringing more than needed is still just covered, and a category without a target is never short', async () => {
    const stove = await cat('gear', 'Stove')
    as(ann)
    await addSupply(null, form({ categoryId: stove.id, name: 'Jetboil' }))
    expect(await status('gear', 'Stove')).toMatchObject({ needed: null, total: 1, short: 0, covered: false })
    as(admin)
    await saveSupplyNeed(stove.id, form({ needed: '1' }))
    as(bob)
    await addSupply(null, form({ categoryId: stove.id, name: 'Pocket Rocket' }))
    expect(await status('gear', 'Stove')).toMatchObject({ needed: 1, total: 2, short: 0, covered: true })
  })

  it('a member changes how many they bring, or stops bringing it, and the item stays in their closet', async () => {
    const cheese = await cat('food', 'Cheese')
    as(ann)
    await addSupply(null, form({ categoryId: cheese.id, name: 'Sharp cheddar block', quantity: '1', notes: '8 oz' }))
    const [item] = await getCloset(ann.id, 'food', tripId)
    expect(item).toMatchObject({ name: 'Sharp cheddar block', categoryName: 'Cheese', bringing: 1, defaultQuantity: 1 })
    await bringSupply(null, item.id, 2)
    expect((await status('food', 'Cheese')).total).toBe(2)
    await bringSupply(null, item.id, 0)
    expect((await status('food', 'Cheese')).total).toBe(0)
    expect((await getCloset(ann.id, 'food', tripId))[0]).toMatchObject({ name: 'Sharp cheddar block', bringing: 0 })
  })

  it('the closet carries over to next year, with nothing marked as coming', async () => {
    const stove = await cat('gear', 'Stove')
    as(ann)
    await addSupply(null, form({ categoryId: stove.id, name: 'Jetboil', quantity: '1' }))
    // Next year's trip.
    await db.update(tripYears).set({ stage: 'archive' }).where(eq(tripYears.id, tripId))
    const next = await createTrip(admin.id, 2028)
    expect(await getCloset(ann.id, 'gear', next.id)).toMatchObject([{ name: 'Jetboil', bringing: 0 }])
    expect((await getSupplyBoard('gear', next.id)).find((c) => c.category.name === 'Stove')).toMatchObject({ total: 0, needed: null })
    // This year's list is untouched.
    expect((await status('gear', 'Stove')).total).toBe(1)
  })

  it('a member cannot touch another member\'s items; an admin can, on their behalf', async () => {
    const stove = await cat('gear', 'Stove')
    as(ann)
    await addSupply(null, form({ categoryId: stove.id, name: 'Jetboil' }))
    const [item] = await getCloset(ann.id, 'gear', tripId)
    as(bob)
    expect(await bringSupply(null, item.id, 0)).toEqual({ ok: false, error: 'That item no longer exists.' })
    expect(await bringSupply(ann.id, item.id, 0)).toEqual({ ok: false, error: 'Admins only' })
    expect(await addSupply(ann.id, form({ categoryId: stove.id, name: 'Sneaky' }))).toEqual({ ok: false, error: 'Admins only' })
    as(admin)
    expect(await bringSupply(ann.id, item.id, 3)).toMatchObject({ ok: true })
    expect((await status('gear', 'Stove')).total).toBe(3)
    expect(await addSupply(ann.id, form({ categoryId: stove.id, name: 'Spare stove' }))).toMatchObject({ ok: true })
    expect((await getCloset(ann.id, 'gear', tripId)).map((i) => i.name)).toEqual(['Jetboil', 'Spare stove'])
    expect(await removeSupply(ann.id, item.id)).toMatchObject({ ok: true })
    expect((await status('gear', 'Stove')).total).toBe(1)
  })

  it('admins add, rename, reorder and archive categories; members cannot', async () => {
    expect(await saveSupplyCategory('food', null, form({ name: 'Tortillas', unit: 'packs' }))).toMatchObject({ ok: true })
    expect((await listCategories('food')).map((c) => [c.name, c.unit])).toEqual([
      ['Salami', null],
      ['Cheese', null],
      ['Tortillas', 'packs'],
    ])
    await moveSupplyCategory((await cat('food', 'Tortillas')).id, -1)
    expect((await listCategories('food')).map((c) => c.name)).toEqual(['Salami', 'Tortillas', 'Cheese'])
    await saveSupplyCategory('food', (await cat('food', 'Salami')).id, form({ name: 'Salami and cured meat', unit: 'chubs' }))
    await archiveSupplyCategory((await cat('food', 'Cheese')).id, true)
    expect((await listCategories('food')).map((c) => c.name)).toEqual(['Salami and cured meat', 'Tortillas'])
    expect(await saveSupplyCategory('food', null, form({ name: 'Tortillas' }))).toMatchObject({ ok: false })
    as(ann)
    expect(await saveSupplyCategory('food', null, form({ name: 'Beer' }))).toEqual({ ok: false, error: 'Admins only' })
    expect(await saveSupplyNeed((await cat('food', 'Tortillas')).id, form({ needed: '60' }))).toEqual({ ok: false, error: 'Admins only' })
  })
})
