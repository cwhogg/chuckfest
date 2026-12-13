'use client'

import { useState, useTransition, type FormEvent, type ReactNode } from 'react'
import type { ActionResult } from '@/server/result'
import { reportProblem } from '@/lib/track'

/**
 * A form bound to a server action that returns an ActionResult; shows errors and a saved note.
 * Whatever was typed stays in the fields when the action fails. Pass `resetOnSuccess` for
 * "add another" forms (comments, new items) that should clear once the action succeeds.
 */
export function ActionForm({
  action,
  children,
  className,
  successMessage = 'Saved',
  resetOnSuccess = false,
}: {
  action: (formData: FormData) => Promise<ActionResult<unknown>>
  children: ReactNode
  className?: string
  successMessage?: string | null
  resetOnSuccess?: boolean
}) {
  const [state, setState] = useState<ActionResult<unknown> | null>(null)
  const [isPending, start] = useTransition()

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    // Include the button that was pressed, so a form can have more than one (e.g. Preview and Apply).
    const submitter = (e.nativeEvent as SubmitEvent).submitter
    const data = new FormData(form, submitter instanceof HTMLButtonElement && submitter.name ? submitter : undefined)
    start(async () => {
      try {
        const result = await action(data)
        setState(result)
        if (!result.ok) reportProblem(result.error)
        if (result.ok && resetOnSuccess) form.reset()
      } catch {
        // The request never reached the site: the connection dropped or the page is out of date.
        setState({ ok: false, error: 'Not saved. Reload the page and try again. What you typed is still here.' })
        reportProblem('Form not saved: the request did not reach the site')
      }
    })
  }

  return (
    <form onSubmit={submit} className={className} aria-busy={isPending}>
      <fieldset disabled={isPending} className="contents">
        {children}
      </fieldset>
      {state && !state.ok && (
        <p role="alert" className="mt-2 text-sm text-ember">
          {state.error}
        </p>
      )}
      {state?.ok && (typeof state.data === 'string' || successMessage) && (
        <p role="status" className="mt-2 whitespace-pre-line text-sm text-pine">
          {typeof state.data === 'string' ? state.data : successMessage}
        </p>
      )}
    </form>
  )
}
