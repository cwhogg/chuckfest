'use client'

import { useState } from 'react'
import { ActionButton } from '@/components/action-button'
import { EmailPreview } from '@/components/email-preview'
import { Field, cn, inputClass } from '@/components/ui'
import { MAX_ONE_OFF_BODY, MAX_ONE_OFF_SUBJECT, ONE_OFF_BUTTONS, type OneOffPath } from '@/lib/one-off'
import { deleteOneOffEmail, saveOneOffEmail, sendOneOffEmail, showOneOffEmail } from './actions'

const PAGES: Record<OneOffPath, string> = { '/dates': 'the Dates page', '/sites': 'the Sites page', '/': 'Home' }

/**
 * One draft: the subject and the email, both editable, with Preview, Save and Send. Preview and
 * Send use what is on the screen, so what you read is what goes out.
 */
export function OneOffDraft({ id, to, subject, body, path }: { id: string; to: string; subject: string; body: string; path: OneOffPath }) {
  const [text, setText] = useState({ subject, body, path })
  const changed = text.subject !== subject || text.body !== body || text.path !== path
  const ready = text.subject.trim() !== '' && text.body.trim() !== ''
  return (
    <div className="space-y-3">
      <p className="text-sm">
        <span className="font-semibold">To:</span> {to} <span className="text-muted">(only)</span>
      </p>
      <Field label="Subject">
        <input value={text.subject} maxLength={MAX_ONE_OFF_SUBJECT} onChange={(e) => setText({ ...text, subject: e.target.value })} className={inputClass} />
      </Field>
      <Field label="Email" hint="Leave a blank line between paragraphs.">
        <textarea
          value={text.body}
          maxLength={MAX_ONE_OFF_BODY}
          rows={Math.min(24, Math.max(6, text.body.split('\n').length + Math.ceil(text.body.length / 160)))}
          onChange={(e) => setText({ ...text, body: e.target.value })}
          className={cn(inputClass, 'h-auto py-2 leading-relaxed')}
        />
      </Field>
      <Field label="Button under the email" hint="Their own one-tap sign-in link.">
        <select value={text.path} onChange={(e) => setText({ ...text, path: e.target.value as OneOffPath })} className={cn(inputClass, 'w-auto')}>
          {(Object.keys(ONE_OFF_BUTTONS) as OneOffPath[]).map((p) => (
            <option key={p} value={p}>
              &ldquo;{ONE_OFF_BUTTONS[p]}&rdquo;: opens {PAGES[p]}
            </option>
          ))}
        </select>
      </Field>
      <div className="flex flex-wrap items-start gap-2">
        <EmailPreview load={() => showOneOffEmail(id, text)} disabled={!ready} />
        <ActionButton action={() => saveOneOffEmail(id, text)} size="sm" variant="secondary" disabled={!changed}>
          Save draft
        </ActionButton>
        <ActionButton
          // A new button whenever the words change, so a half-confirmed send of older words cannot linger.
          key={`${text.subject}|${text.body.length}|${text.path}`}
          action={() => sendOneOffEmail(id, text)}
          requireCurrent
          size="sm"
          disabled={!ready}
          confirm={`Email ${to} "${text.subject.trim()}"?`}
        >
          Send to {to}
        </ActionButton>
        <ActionButton action={() => deleteOneOffEmail(id)} size="sm" variant="quiet" confirm="Delete this draft?">
          Delete
        </ActionButton>
      </div>
      {changed && <p className="text-xs text-muted">Changed since it was last saved. Preview and Send use what is written here.</p>}
    </div>
  )
}

/** A sent one: what went out, shown as it was written, and a way to clear it from the list. */
export function OneOffSent({ id, to, subject, body, when }: { id: string; to: string; subject: string; body: string; when: string }) {
  return (
    <details>
      <summary className="cursor-pointer text-sm">
        <span className="font-semibold text-pine">Sent</span> to {to}, {when}: {subject}
      </summary>
      <p className="mt-2 whitespace-pre-line rounded-lg bg-paper px-3 py-2 text-sm">{body}</p>
      <div className="mt-1">
        <ActionButton action={() => deleteOneOffEmail(id)} size="sm" variant="quiet" confirm="Remove it from this list? The email itself has been sent and stays in the message log.">
          Remove from this list
        </ActionButton>
      </div>
    </details>
  )
}
