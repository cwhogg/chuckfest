'use client'

import { useEffect } from 'react'
import { keepPushFresh } from '@/lib/push-client'
import { savePush } from '@/app/(app)/me/push-actions'

/** On every signed-in page: once a day, checks that this device's notifications are still signed up. Shows nothing. */
export function PushKeeper({ publicKey }: { publicKey: string }) {
  useEffect(() => {
    void keepPushFresh(publicKey, savePush)
  }, [publicKey])
  return null
}
