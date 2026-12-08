'use server'

import { revalidatePath } from 'next/cache'
import { memberOrThrow } from '@/server/session'
import { attempt } from '@/server/result'
import { requestEmailChange, updateProfile } from '@/server/members'
import { sendEmail } from '@/server/notify'
import { appUrl } from '@/server/jobs'
import { emailChange } from '@/emails/messages'

const text = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? '').trim()
  return v ? v.slice(0, 200) : null
}

export async function saveProfile(formData: FormData) {
  return attempt(async () => {
    const member = await memberOrThrow()
    const emergencyEmail = text(formData, 'emergencyContactEmail')
    if (emergencyEmail && !/^\S+@\S+\.\S+$/.test(emergencyEmail)) throw new Error('Emergency contact email looks wrong')
    await updateProfile(member.id, {
      name: text(formData, 'name') ?? '',
      phone: text(formData, 'phone'),
      emergencyContactName: text(formData, 'emergencyContactName'),
      emergencyContactPhone: text(formData, 'emergencyContactPhone'),
      emergencyContactEmail: emergencyEmail?.toLowerCase() ?? null,
      diet: text(formData, 'diet'),
      notifyEmail: formData.get('notifyEmail') === 'on',
      // The text-message switch is only shown while texting is on; leave the setting alone otherwise.
      ...(process.env.SMS_ENABLED === 'true' ? { notifySms: formData.get('notifySms') === 'on' } : {}),
    })
    revalidatePath('/', 'layout')
  })
}

/** Start changing the signed-in member's email. The new address must open the link we send it. */
export async function changeEmail(formData: FormData) {
  return attempt(async () => {
    const member = await memberOrThrow()
    const { token, email } = await requestEmailChange(member.id, String(formData.get('email') ?? ''))
    const result = await sendEmail({
      kind: 'email_change',
      dedupeKey: `email_change:${token}`,
      memberId: member.id,
      to: email,
      ...emailChange(appUrl(`/api/email-change?token=${token}`)),
    })
    if (result.status !== 'sent') throw new Error('We could not send the confirmation email just now. Try again in a few minutes, or ask an admin to update your address.')
    return `We sent a link to ${email}. Open it within 24 hours to finish.`
  })
}
