'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Button, Card } from '@/components/ui'
import { readPushState, turnOffPush, turnOnPush, type PushState } from '@/lib/push-client'
import { removePush, savePush, testPush } from '@/app/(app)/me/push-actions'

/** On the profile page: notifications for the device in the member's hand, with a test. */
export function PushCard({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null)

  useEffect(() => {
    let stopped = false
    readPushState().then((s) => {
      if (!stopped) setState(s)
    })
    return () => {
      stopped = true
    }
  }, [])

  const turnOn = async () => {
    setBusy(true)
    setNote(null)
    const outcome = await turnOnPush(publicKey, savePush)
    setBusy(false)
    if (outcome === 'failed') return setNote({ good: false, text: 'Notifications were not turned on. Try again, and choose Allow when the phone asks.' })
    setState(outcome)
  }
  const turnOff = async () => {
    setBusy(true)
    setNote(null)
    await turnOffPush(removePush)
    setBusy(false)
    setState('off')
  }
  const test = async () => {
    setBusy(true)
    setNote(null)
    const result = await testPush().catch(() => ({ ok: false as const, error: 'That did not get through. Check your signal and try again.' }))
    setBusy(false)
    setNote(result.ok ? { good: true, text: 'Sent. It should arrive within a few seconds. If this screen is open, look in your notifications.' } : { good: false, text: result.error })
  }

  return (
    <Card className="mb-5">
      <h2 className="text-base font-semibold">Notifications on this device</h2>
      {state === null ? (
        <p className="text-sm text-muted">Checking…</p>
      ) : state === 'on' ? (
        <>
          <p className="text-sm text-muted">
            <span className="font-semibold text-pine">On.</span> Reminders arrive here as well as by email, and tapping one opens Chuckfest.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={test} disabled={busy}>
              Send me a test
            </Button>
            <Button type="button" variant="quiet" onClick={turnOff} disabled={busy}>
              Turn off
            </Button>
          </div>
        </>
      ) : state === 'off' ? (
        <>
          <p className="text-sm text-muted">Get reminders as notifications on this device, as well as by email. Tapping one opens Chuckfest.</p>
          <Button type="button" className="mt-3" onClick={turnOn} disabled={busy}>
            {busy ? 'Turning on…' : 'Turn on notifications'}
          </Button>
        </>
      ) : state === 'needs-home-screen' ? (
        <p className="text-sm text-muted">
          On an iPhone, notifications only work in the Chuckfest app on your Home Screen. Add it from the{' '}
          <Link href="/map" className="font-semibold text-lake underline underline-offset-2">
            Map tab
          </Link>
          , open the app from its icon, then come back to this page there.
        </p>
      ) : state === 'blocked' ? (
        <p className="text-sm text-muted">
          Notifications are blocked for Chuckfest on this device. To allow them on an iPhone, open Settings, then Notifications, then Chuckfest. In a browser, use the site settings beside the address.
        </p>
      ) : (
        <p className="text-sm text-muted">This browser cannot show notifications. Reminders still come by email.</p>
      )}
      {note && (
        <p role="status" className={note.good ? 'mt-3 rounded-lg bg-pine-soft px-3 py-2 text-sm text-pine' : 'mt-3 rounded-lg bg-ember-soft px-3 py-2 text-sm text-ember'}>
          {note.text}
        </p>
      )}
    </Card>
  )
}
