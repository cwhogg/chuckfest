'use client'

import { useRef, useState, useTransition } from 'react'
import type { ActionResult } from '@/server/result'
import { Button } from './ui'

export type EmailPreviewData = { subject: string; html: string; to: string }

/**
 * A "Preview" button for an email an admin is about to send. It asks the site for the email as it
 * would go out right now and shows it in a window over the page: who gets it, the subject, and the
 * email itself. Looking sends nothing and changes nothing.
 */
export function EmailPreview({ load, disabled }: { load: () => Promise<ActionResult<EmailPreviewData>>; disabled?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [mail, setMail] = useState<EmailPreviewData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isPending, start] = useTransition()

  const open = () =>
    start(async () => {
      setError(null)
      try {
        const res = await load()
        if (!res.ok || !res.data) return setError(res.ok ? 'There is nothing to preview.' : res.error)
        setMail(res.data)
        dialog.current?.showModal()
      } catch {
        setError('The preview did not load. Reload the page and try again.')
      }
    })

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button type="button" size="sm" variant="quiet" onClick={open} disabled={disabled || isPending}>
        {isPending ? 'Loading…' : 'Preview'}
      </Button>
      {error && <span className="text-sm text-ember">{error}</span>}
      <dialog
        ref={dialog}
        aria-label="Email preview"
        className="m-auto w-[min(580px,calc(100vw-1.5rem))] rounded-xl border border-line bg-card p-0 text-ink shadow-xl backdrop:bg-ink/50"
        // A press on the dimmed area outside the window closes it.
        onClick={(e) => e.target === dialog.current && dialog.current?.close()}
      >
        {mail && (
          <div className="flex max-h-[calc(100dvh-1.5rem)] flex-col">
            <div className="space-y-1 border-b border-line px-4 py-3 text-sm">
              <p className="text-xs font-semibold text-muted">Preview. Nothing has been sent.</p>
              <p>
                <span className="font-semibold">To:</span> {mail.to}
              </p>
              <p>
                <span className="font-semibold">Subject:</span> {mail.subject}
              </p>
            </div>
            {/* The email's own HTML, shut in a frame that can run nothing and go nowhere. */}
            <iframe title="The email" sandbox="" srcDoc={mail.html} className="h-[60dvh] w-full bg-paper" />
            <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
              <p className="text-xs text-muted">The button in the real email is each person&apos;s own sign-in link.</p>
              <Button type="button" size="sm" variant="secondary" onClick={() => dialog.current?.close()}>
                Close
              </Button>
            </div>
          </div>
        )}
      </dialog>
    </span>
  )
}
