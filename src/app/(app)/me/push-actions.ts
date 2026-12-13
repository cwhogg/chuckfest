'use server'

import { headers } from 'next/headers'
import { memberOrThrow } from '@/server/session'
import { attempt } from '@/server/result'
import { removePushDevice, savePushDevice, sendTestPush } from '@/server/push'

/** Notifications were turned on (or re-checked) on the device this request came from. */
export async function savePush(device: unknown, installed: boolean) {
  return attempt(async () => {
    const member = await memberOrThrow()
    await savePushDevice(member.id, device, (await headers()).get('user-agent'), installed === true)
  })
}

export async function removePush(endpoint: string) {
  return attempt(async () => {
    const member = await memberOrThrow()
    await removePushDevice(member.id, String(endpoint).slice(0, 1000))
  })
}

/** Send the signed-in member a notification, to see that it arrives. */
export async function testPush() {
  return attempt(async () => {
    const member = await memberOrThrow()
    const result = await sendTestPush(member.id)
    if (!result) throw new Error('Notifications are not on for any of your devices.')
    if (result.status === 'failed') throw new Error('The notification could not be sent. Turn notifications off and on again, then try once more.')
    if (result.status === 'skipped') throw new Error('Notifications are no longer on for this device. Turn them on again.')
  })
}
