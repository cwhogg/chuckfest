'use server'

import { revalidatePath } from 'next/cache'
import { parse } from 'csv-parse/sync'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { members } from '@/db/schema'
import { adminOrThrow } from '@/server/session'
import { attempt } from '@/server/result'
import { addMember, adminUpdateMember, normalizePhone, personalLinkFor, reissuePersonalLink } from '@/server/members'
import { appUrl } from '@/server/jobs'

const txt = (f: FormData, k: string) => String(f.get(k) ?? '').trim() || null
const done = () => revalidatePath('/admin/members')

export async function updateMember(id: string, formData: FormData) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const email = txt(formData, 'email')
    if (!email || !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid email')
    await adminUpdateMember(admin.id, id, {
      name: txt(formData, 'name') ?? undefined,
      email,
      phone: txt(formData, 'phone'),
      role: formData.get('role') === 'admin' ? 'admin' : 'member',
      isActive: formData.get('isActive') === 'on',
    })
    done()
  })
}

export async function createMember(formData: FormData) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const name = txt(formData, 'name')
    const email = txt(formData, 'email')
    if (!name || !email || !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Name and a valid email are required')
    await addMember(admin.id, { name, email, phone: txt(formData, 'phone') })
    done()
  })
}

/**
 * Paste a roster: one member per line, "full name, email, phone". A line updates the member
 * with that email or that exact full name, and otherwise adds a new member. There is no
 * first-name matching: two members can share a first name. `mode=preview` changes nothing.
 */
export async function importRoster(formData: FormData) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const apply = formData.get('mode') === 'apply'
    const rows: string[][] = parse(String(formData.get('roster') ?? ''), { relax_column_count: true, skip_empty_lines: true, trim: true })
    const everyone = await db.select().from(members)
    const taken = new Set<string>()
    const lines: string[] = []
    let changed = 0
    for (const [name, emailRaw, phoneRaw] of rows) {
      if (!name || name.toLowerCase() === 'name') continue
      const email = emailRaw?.toLowerCase()
      if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
        lines.push(`${name}: skipped, no valid email`)
        continue
      }
      if (taken.has(email)) {
        lines.push(`${name}: skipped, ${email} appears twice in this list`)
        continue
      }
      let phone: string | null = null
      let phoneNote = ''
      try {
        phone = normalizePhone(phoneRaw)
      } catch {
        phoneNote = ` (phone "${phoneRaw}" not understood, left out)`
      }
      const byEmail = everyone.find((m) => m.email === email)
      const byName = everyone.filter((m) => m.name.trim().toLowerCase() === name.toLowerCase())
      if (!byEmail && byName.length > 1) {
        lines.push(`${name}: skipped, more than one member has that name; edit them below instead`)
        continue
      }
      const match = byEmail ?? byName[0]
      taken.add(email)
      if (match) {
        const what = [match.name !== name ? `name "${match.name}" → "${name}"` : '', match.email !== email ? 'email' : '', phone && phone !== match.phone ? 'mobile' : ''].filter(Boolean)
        if (!what.length) {
          lines.push(`${name}: already up to date${phoneNote}`)
          continue
        }
        if (apply) await db.update(members).set({ name, email, ...(phone ? { phone } : {}) }).where(eq(members.id, match.id))
        lines.push(`${name}: ${apply ? 'updated' : 'will update'} ${what.join(', ')}${phoneNote}`)
      } else {
        if (apply) await addMember(admin.id, { name, email, phone })
        lines.push(`${name}: ${apply ? 'added as a new member' : 'will be added as a NEW member'}${phoneNote}`)
      }
      changed++
    }
    if (!lines.length) throw new Error('Nothing to import. Put one person per line: full name, email, mobile.')
    if (apply) done()
    return [apply ? `Done: ${changed} ${changed === 1 ? 'change' : 'changes'}.` : `Preview only, nothing changed yet. Press Apply to make ${changed} ${changed === 1 ? 'change' : 'changes'}.`, ...lines].join('\n')
  })
}

export async function getPersonalLink(memberId: string) {
  return attempt(async () => {
    await adminOrThrow()
    return appUrl(await personalLinkFor(memberId))
  })
}

export async function resetPersonalLink(memberId: string) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    return appUrl(await reissuePersonalLink(admin.id, memberId))
  })
}
