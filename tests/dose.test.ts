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
import { auditLog, doses } from '@/db/schema'
import { amountForTpe, formatAmount, levelFor, roundToStep, singular, tpeFor, tpePerUnit } from '@/lib/dose'
import { createTrip } from '@/server/trips'
import { getDoseBoard, listProducts } from '@/server/dose'
import { clearDose, deleteDoseProduct, saveDose, saveDoseProduct } from '@/app/(app)/trip/bring-actions'

// Strengths from the group's planning sheet: a powder (per gram) and a gummy (per piece).
const POWDER = { psilocybinMg: 13.257, psilocinMg: 0.587 }
const GUMMY = { psilocybinMg: 0.714, psilocinMg: 0.671 }

const form = (fields: Record<string, string>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

describe('TPE maths', () => {
  it('adds psilocin at 1.39 to the psilocybin', () => {
    expect(tpePerUnit(POWDER)).toBeCloseTo(14.07293, 5)
    expect(tpePerUnit(GUMMY)).toBeCloseTo(1.64669, 5)
  })

  it.each([
    [0.5, 7.04],
    [1, 14.07],
    [1.5, 21.11],
    [2, 28.15],
    [2.5, 35.18],
    [2.7, 38.0],
    [3, 42.22],
  ])('%s g of the powder is %s mg', (grams, mg) => {
    expect(tpeFor(grams, POWDER)).toBeCloseTo(mg, 2)
  })

  it.each([
    [1, 1.65],
    [5, 8.23],
    [10, 16.47],
    [11, 18.11],
  ])('%s gummies is %s mg', (n, mg) => {
    expect(tpeFor(n, GUMMY)).toBeCloseTo(mg, 2)
  })

  it('works an amount back from a target TPE, on the product step', () => {
    expect(amountForTpe(35, POWDER, 0.1)).toBe(2.5)
    expect(amountForTpe(38, POWDER, 0.1)).toBe(2.7)
    expect(amountForTpe(18, GUMMY, 1)).toBe(11)
    expect(amountForTpe(18, GUMMY, 0.5)).toBe(11)
    expect(amountForTpe(0, POWDER, 0.1)).toBe(0)
    expect(roundToStep(0.1 + 0.2, 0.1)).toBe(0.3)
  })

  it('gives one level to every TPE', () => {
    expect([0, 10, 19.9, 20, 29.9, 30, 35, 49.9, 50, 80].map((mg) => levelFor(mg).label)).toEqual(['Low', 'Low', 'Low', 'Medium', 'Medium', 'High', 'High', 'High', 'Heroic', 'Heroic'])
  })

  it('writes amounts the way people say them', () => {
    expect(formatAmount(2.5, 'g')).toBe('2.5 g')
    expect(formatAmount(1, 'g')).toBe('1 g')
    expect(formatAmount(11, 'gummies')).toBe('11 gummies')
    expect(formatAmount(1, 'gummies')).toBe('1 gummy')
    expect(singular('chips')).toBe('chip')
  })
})

describe('the dose board', () => {
  let db: Db
  let admin: Who
  let ann: Who
  let bob: Who
  let trip: { id: string; year: number }
  const as = (who: Who | null) => {
    current = who
  }

  beforeEach(async () => {
    db = await freshDb()
    const who = async (name: string, role: 'admin' | 'member'): Promise<Who> => {
      const m = await seedMember(db, { name, role })
      return { id: m.id, name: m.name, email: m.email, role }
    }
    admin = await who('Admin', 'admin')
    ann = await who('Ann', 'member')
    bob = await who('Bob', 'member')
    trip = await createTrip(admin.id, 2027)
    as(admin)
    await saveDoseProduct(null, form({ name: 'Powder', unit: 'g', step: '0.1', psilocybinMg: '13.257', psilocinMg: '0.587' }))
    await saveDoseProduct(null, form({ name: 'Gummies', unit: 'gummies', step: '1', psilocybinMg: '0.714', psilocinMg: '0.671' }))
  })

  const products = async () => Object.fromEntries((await listProducts(trip.id)).map((p) => [p.name, p.id]))
  const row = async (id: string) => (await getDoseBoard(trip)).board.find((r) => r.memberId === id)!

  it('a member picks a dose and everyone sees it with the TPE', async () => {
    const p = await products()
    as(ann)
    expect(await saveDose(null, form({ productId: p.Powder, amount: '2.5' }))).toEqual({ ok: true, data: undefined })
    expect((await row(ann.id)).current).toMatchObject({ productName: 'Powder', unit: 'g', amount: 2.5 })
    expect((await row(ann.id)).current!.tpeMg).toBeCloseTo(35.18, 2)
    as(bob)
    await saveDose(null, form({ productId: p.Gummies, amount: '11' }))
    const board = await getDoseBoard(trip)
    expect(board.picked).toBe(2)
    expect(board.totals).toEqual([
      { productId: p.Powder, name: 'Powder', unit: 'g', amount: 2.5, people: 1 },
      { productId: p.Gummies, name: 'Gummies', unit: 'gummies', amount: 11, people: 1 },
    ])
  })

  it('snaps an amount to the product step and refuses nonsense', async () => {
    const p = await products()
    as(ann)
    await saveDose(null, form({ productId: p.Powder, amount: '2.44' }))
    expect((await row(ann.id)).current!.amount).toBe(2.4)
    expect(await saveDose(null, form({ productId: p.Powder, amount: '0' }))).toEqual({ ok: false, error: 'Enter an amount more than 0.' })
    expect(await saveDose(null, form({ productId: p.Powder, amount: '' }))).toEqual({ ok: false, error: 'Enter an amount.' })
    expect(await saveDose(null, form({ productId: 'nope', amount: '1' }))).toEqual({ ok: false, error: 'Pick a product from the list.' })
    expect((await row(ann.id)).current!.amount).toBe(2.4)
  })

  it('only an admin can set or clear someone else\'s dose', async () => {
    const p = await products()
    as(ann)
    expect(await saveDose(bob.id, form({ productId: p.Powder, amount: '1' }))).toEqual({ ok: false, error: 'Admins only' })
    expect(await clearDose(bob.id)).toEqual({ ok: false, error: 'Admins only' })
    as(admin)
    expect(await saveDose(bob.id, form({ productId: p.Powder, amount: '2' }))).toMatchObject({ ok: true })
    expect((await row(bob.id)).current!.amount).toBe(2)
    expect(await clearDose(bob.id)).toMatchObject({ ok: true })
    expect((await row(bob.id)).current).toBeNull()
  })

  it('shows last year beside this year', async () => {
    await db.insert(doses).values({ year: 2026, memberId: ann.id, tpeMg: 35 })
    expect((await row(ann.id)).lastYear).toEqual({ tpeMg: 35 })
    expect((await row(bob.id)).lastYear).toBeNull()
  })

  it('a change in a product\'s strength is carried into the doses picked from it', async () => {
    const p = await products()
    as(ann)
    await saveDose(null, form({ productId: p.Powder, amount: '2' }))
    as(admin)
    await saveDoseProduct(p.Powder, form({ name: 'Powder, batch 2', unit: 'g', step: '0.1', psilocybinMg: '10', psilocinMg: '0' }))
    expect((await row(ann.id)).current).toMatchObject({ productName: 'Powder, batch 2', amount: 2, tpeMg: 20 })
    // Removing the product keeps the person's record, without a product to edit.
    await deleteDoseProduct(p.Powder)
    expect((await row(ann.id)).current).toMatchObject({ productId: null, productName: 'Powder, batch 2', tpeMg: 20 })
    as(ann)
    expect(await saveDoseProduct(null, form({ name: 'X', unit: 'g', step: '0.1', psilocybinMg: '1', psilocinMg: '0' }))).toEqual({ ok: false, error: 'Admins only' })
  })

  it('keeps amounts out of the activity log', async () => {
    const p = await products()
    as(ann)
    await saveDose(null, form({ productId: p.Powder, amount: '2.5' }))
    const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, 'dose.set'))
    expect(entry.details).toEqual({ cleared: false })
  })
})
