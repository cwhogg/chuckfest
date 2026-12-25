'use server'

import { revalidatePath } from 'next/cache'
import { adminOrThrow } from '@/server/session'
import { attempt } from '@/server/result'
import { getMemberById } from '@/server/members'
import { deliver } from '@/server/jobs'
import { emailLayout } from '@/emails/layout'
import { createOneOff, deleteOneOff, previewOneOff, saveOneOff, sendOneOff } from '@/server/one-off'

export async function sendTestToMe() {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const me = await getMemberById(admin.id)
    if (!me) throw new Error('Unknown member')
    const results = await deliver(
      me,
      {
        subject: 'Chuckfest test message',
        html: emailLayout({ heading: 'It works', body: '<p>This is a test from the Chuckfest admin page.</p>' }),
        text: 'This is a test from the Chuckfest admin page.',
        sms: 'Chuckfest: test message from the admin page.',
      },
      'test',
      `test:${me.id}:${Date.now()}`,
    )
    revalidatePath('/admin/messages')
    const summary = results.map((r) => r.status + (r.error ? ` (${r.error})` : '')).join(', ')
    return `Result: ${summary || 'nothing sent (both channels off in your profile)'}`
  })
}

// --- One-off emails: written by an admin for one member. ---
type Draft = { subject: string; body: string; path: string }

export async function startOneOffEmail(formData: FormData) {
  return attempt(async () => {
    await adminOrThrow()
    const memberId = String(formData.get('memberId') ?? '')
    if (!memberId) throw new Error('Choose who it is for.')
    await createOneOff(memberId)
    revalidatePath('/admin/messages')
  })
}

/**
 * Keep what has been typed so far, called by the page itself a moment after typing stops. It
 * does not redraw the page, so the cursor and anything typed meanwhile are left alone.
 */
export async function autosaveOneOffEmail(id: string, draft: Draft) {
  return attempt(async () => {
    await adminOrThrow()
    return saveOneOff(id, draft)
  })
}

/** The email as it would arrive, from what is on the screen. Sends and saves nothing. */
export async function showOneOffEmail(id: string, draft: Draft) {
  return attempt(async () => {
    await adminOrThrow()
    return previewOneOff(id, draft)
  })
}

export async function sendOneOffEmail(id: string, draft: Draft) {
  return attempt(async () => {
    const admin = await adminOrThrow()
    const result = await sendOneOff(admin.id, id, draft)
    revalidatePath('/admin/messages')
    return result
  })
}

export async function deleteOneOffEmail(id: string) {
  return attempt(async () => {
    await adminOrThrow()
    await deleteOneOff(id)
    revalidatePath('/admin/messages')
  })
}
