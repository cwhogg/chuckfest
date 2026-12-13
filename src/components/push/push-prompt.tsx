'use client'

import { useEffect, useState } from 'react'
import { BellRing } from 'lucide-react'
import { Button } from '@/components/ui'
import { pushNotAskedYet, readPushState, turnOnPush } from '@/lib/push-client'
import { savePush } from '@/app/(app)/me/push-actions'

const ASKED = 'cf-push-asked'

/**
 * On Home: offers notifications on a device that can show them and has not been asked. Shown
 * once; "Not now" puts it away for good on this device (the profile page still has the switch).
 */
export function PushPrompt({ publicKey }: { publicKey: string }) {
  const [show, setShow] = useState<'ask' | 'on' | 'failed' | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let stopped = false
    let asked = false
    try {
      asked = localStorage.getItem(ASKED) === 'yes'
    } catch {
      // Private browsing: ask.
    }
    if (asked || !pushNotAskedYet()) return
    readPushState().then((state) => {
      if (!stopped && state === 'off') setShow('ask')
    })
    return () => {
      stopped = true
    }
  }, [])

  const done = () => {
    try {
      localStorage.setItem(ASKED, 'yes')
    } catch {
      // It will offer once more next time.
    }
  }

  if (!show) return null
  if (show === 'on') {
    return (
      <p role="status" className="rounded-xl border border-pine/30 bg-pine-soft px-4 py-3 text-[15px] font-semibold text-pine">
        Notifications are on for this device.
      </p>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-gold bg-gold-soft px-4 py-2.5">
      <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
        <BellRing size={20} className="hidden shrink-0 text-bark sm:block" aria-hidden />
        <div className="min-w-0">
          <p className="font-semibold leading-snug text-bark">Get reminders on this device</p>
          <p className="text-sm leading-snug text-bark/80">
            {show === 'failed' ? 'That did not turn them on. Try again, and choose Allow when asked.' : 'One tap opens Chuckfest. You still get the emails.'}
          </p>
        </div>
      </div>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            const outcome = await turnOnPush(publicKey, savePush)
            setBusy(false)
            if (outcome === 'failed') return setShow('failed')
            done()
            setShow(outcome === 'on' ? 'on' : null)
          }}
        >
          {busy ? 'Turning on…' : 'Turn on'}
        </Button>
        <Button
          type="button"
          variant="quiet"
          size="sm"
          disabled={busy}
          onClick={() => {
            done()
            setShow(null)
          }}
        >
          Not now
        </Button>
      </div>
    </div>
  )
}
