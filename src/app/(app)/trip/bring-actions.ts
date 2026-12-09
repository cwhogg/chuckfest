'use server'

import { revalidatePath } from 'next/cache'
import { SUPPLY_KINDS, type SupplyKind } from '@/db/schema'
import { adminOrThrow, memberOrThrow } from '@/server/session'
import { attempt } from '@/server/result'
import { getActiveTrip } from '@/server/trips'
import { getMemberById } from '@/server/members'
import { addItem, moveCategory, removeItem, saveCategory, setBringing, setCategoryArchived, setNeed, updateItem } from '@/server/supplies'
import { removeProduct, saveProduct, setDose, setDoseNotes } from '@/server/dose'

const done = () => revalidatePath('/trip', 'layout')
const txt = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
const num = (f: FormData, k: string) => {
  const v = txt(f, k)
  return v === '' || !Number.isFinite(Number(v)) ? null : Number(v)
}

/**
 * Who an action is for. A member acts for themselves; an admin may act for anyone by
 * passing that member's id.
 */
async function who(forMemberId?: string | null) {
  const actor = await memberOrThrow()
  const trip = await getActiveTrip()
  if (!trip) throw new Error('No trip is being planned')
  if (!forMemberId || forMemberId === actor.id) return { actor, trip, memberId: actor.id }
  if (actor.role !== 'admin') throw new Error('Admins only')
  if (!(await getMemberById(forMemberId))) throw new Error('Unknown member')
  return { actor, trip, memberId: forMemberId }
}

async function adminTrip() {
  const admin = await adminOrThrow()
  const trip = await getActiveTrip()
  if (!trip) throw new Error('No trip is being planned')
  return { admin, trip }
}

const kindOf = (kind: string): SupplyKind => {
  if (!SUPPLY_KINDS.includes(kind as SupplyKind)) throw new Error('Unknown list')
  return kind as SupplyKind
}

// --- Shared gear and food ---------------------------------------------------

export async function addSupply(forMemberId: string | null, formData: FormData) {
  return attempt(async () => {
    const { actor, trip, memberId } = await who(forMemberId)
    await addItem(actor.id, memberId, trip.id, { categoryId: txt(formData, 'categoryId'), name: txt(formData, 'name'), quantity: num(formData, 'quantity') ?? 1, notes: txt(formData, 'notes') })
    done()
  })
}

export async function editSupply(forMemberId: string | null, itemId: string, formData: FormData) {
  return attempt(async () => {
    const { actor, memberId } = await who(forMemberId)
    await updateItem(actor.id, memberId, itemId, { name: txt(formData, 'name'), categoryId: txt(formData, 'categoryId'), defaultQuantity: num(formData, 'quantity') ?? 1, notes: txt(formData, 'notes') })
    done()
  })
}

export async function removeSupply(forMemberId: string | null, itemId: string) {
  return attempt(async () => {
    const { actor, memberId } = await who(forMemberId)
    await removeItem(actor.id, memberId, itemId)
    done()
  })
}

export async function bringSupply(forMemberId: string | null, itemId: string, quantity: number) {
  return attempt(async () => {
    const { actor, trip, memberId } = await who(forMemberId)
    await setBringing(actor.id, memberId, trip.id, itemId, quantity)
    done()
  })
}

export async function saveSupplyCategory(kind: string, id: string | null, formData: FormData) {
  return attempt(async () => {
    const { admin } = await adminTrip()
    await saveCategory(admin.id, kindOf(kind), id, { name: txt(formData, 'name'), unit: txt(formData, 'unit') })
    done()
  })
}

export async function archiveSupplyCategory(id: string, archived: boolean) {
  return attempt(async () => {
    const { admin } = await adminTrip()
    await setCategoryArchived(admin.id, id, archived)
    done()
  })
}

export async function moveSupplyCategory(id: string, by: -1 | 1) {
  return attempt(async () => {
    const { admin } = await adminTrip()
    await moveCategory(admin.id, id, by === -1 ? -1 : 1)
    done()
  })
}

export async function saveSupplyNeed(categoryId: string, formData: FormData) {
  return attempt(async () => {
    const { admin, trip } = await adminTrip()
    await setNeed(admin.id, trip.id, categoryId, num(formData, 'needed'), txt(formData, 'note'))
    done()
  })
}

// --- Dose ------------------------------------------------------------------

export async function saveDose(forMemberId: string | null, formData: FormData) {
  return attempt(async () => {
    const { actor, trip, memberId } = await who(forMemberId)
    const amount = num(formData, 'amount')
    if (amount == null) throw new Error('Enter an amount.')
    await setDose(actor.id, trip, memberId, { productId: txt(formData, 'productId'), amount })
    done()
  })
}

export async function clearDose(forMemberId: string | null) {
  return attempt(async () => {
    const { actor, trip, memberId } = await who(forMemberId)
    await setDose(actor.id, trip, memberId, null)
    done()
  })
}

export async function saveDoseProduct(id: string | null, formData: FormData) {
  return attempt(async () => {
    const { admin, trip } = await adminTrip()
    await saveProduct(admin.id, trip, id, {
      name: txt(formData, 'name'),
      unit: txt(formData, 'unit'),
      step: num(formData, 'step') ?? 0,
      psilocybinMg: num(formData, 'psilocybinMg') ?? -1,
      psilocinMg: num(formData, 'psilocinMg') ?? 0,
    })
    done()
  })
}

export async function deleteDoseProduct(id: string) {
  return attempt(async () => {
    const { admin, trip } = await adminTrip()
    await removeProduct(admin.id, trip.id, id)
    done()
  })
}

export async function saveDoseNotes(formData: FormData) {
  return attempt(async () => {
    const { admin } = await adminTrip()
    await setDoseNotes(admin.id, txt(formData, 'notes'))
    done()
  })
}
