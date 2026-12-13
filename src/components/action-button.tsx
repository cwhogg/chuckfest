'use client'

import { useState, useTransition, type ReactNode } from 'react'
import type { ActionResult } from '@/server/result'
import { pageIsCurrent } from '@/lib/freshness'
import { reportProblem } from '@/lib/track'
import { Button } from './ui'

/**
 * A button that runs a server action, shows progress, and shows any error inline.
 *
 * With `requireCurrent`, the button first checks that this page is the live version of the site.
 * If the site has been updated since the page loaded, nothing runs and the page reloads: used for
 * anything that sends messages, so an old tab can never send the old wording.
 */
export function ActionButton({
  action,
  children,
  pending,
  confirm,
  onDone,
  requireCurrent,
  ...buttonProps
}: {
  action: () => Promise<ActionResult<unknown>>
  children: ReactNode
  pending?: ReactNode
  confirm?: string
  onDone?: () => void
  requireCurrent?: boolean
} & Omit<React.ComponentProps<typeof Button>, 'onClick' | 'children'>) {
  const [isPending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [askConfirm, setAskConfirm] = useState(false)

  const run = () =>
    start(async () => {
      setError(null)
      setNote(null)
      setAskConfirm(false)
      if (requireCurrent && !(await pageIsCurrent())) {
        setError('Nothing was sent: this page is out of date because the site has been updated. Reloading it now. Then press the button again.')
        setTimeout(() => window.location.reload(), 3500)
        return
      }
      try {
        const res = await action()
        if (!res.ok) {
          setError(res.error)
          reportProblem(res.error)
        }
        else {
          if (typeof res.data === 'string') setNote(res.data)
          onDone?.()
        }
      } catch {
        // The request never reached the site: the connection dropped or the page is out of date.
        setError('That did not go through. Reload the page and try again.')
        reportProblem('Button press did not go through: the request did not reach the site')
      }
    })

  return (
    <span className="inline-flex flex-col items-start gap-1">
      {askConfirm ? (
        <span className="inline-flex items-center gap-2">
          <span className="text-sm text-ink">{confirm}</span>
          <Button size="sm" variant="danger" onClick={run} disabled={isPending}>
            Confirm
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setAskConfirm(false)}>
            Cancel
          </Button>
        </span>
      ) : (
        <Button {...buttonProps} disabled={isPending || buttonProps.disabled} onClick={() => (confirm ? setAskConfirm(true) : run())}>
          {isPending && pending ? pending : children}
        </Button>
      )}
      {error && <span className="text-sm text-ember">{error}</span>}
      {note && <span className="text-sm text-muted">{note}</span>}
    </span>
  )
}
