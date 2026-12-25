'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ActionButton } from '@/components/action-button'
import { EmailPreview } from '@/components/email-preview'
import { Field, cn, inputClass } from '@/components/ui'
import { MAX_ONE_OFF_BODY, MAX_ONE_OFF_SUBJECT, ONE_OFF_BUTTONS, type OneOffPath } from '@/lib/one-off'
import { reportProblem } from '@/lib/track'
import { autosaveOneOffEmail, deleteOneOffEmail, sendOneOffEmail, showOneOffEmail } from './actions'

const PAGES: Record<OneOffPath, string> = { '/dates': 'the Dates page', '/sites': 'the Sites page', '/': 'Home' }

type Text = { subject: string; body: string; path: OneOffPath }
const same = (a: Text, b: Text) => a.subject === b.subject && a.body === b.body && a.path === b.path

// What is being typed is also kept on this device until the site confirms it has it, so a
// dropped connection or a closed tab cannot lose it. `base` is what the site had when the typing
// started: the copy is only brought back if the site still has exactly that.
const localKey = (id: string) => `cf-oneoff-${id}`
function keepLocally(id: string, text: Text, base: Text) {
  try {
    localStorage.setItem(localKey(id), JSON.stringify({ text, base }))
  } catch {
    // Private browsing or a full disk: the site copy is still saved a moment later.
  }
}
function forgetLocally(id: string) {
  try {
    localStorage.removeItem(localKey(id))
  } catch {
    // Nothing to forget.
  }
}
function keptLocally(id: string): { text: Text; base: Text } | null {
  try {
    const kept = JSON.parse(localStorage.getItem(localKey(id)) ?? 'null')
    const ok = (t: unknown): t is Text => !!t && typeof (t as Text).subject === 'string' && typeof (t as Text).body === 'string' && (t as Text).path in ONE_OFF_BUTTONS
    return kept && ok(kept.text) && ok(kept.base) ? kept : null
  } catch {
    return null
  }
}

const SAVE_AFTER_MS = 700

/**
 * One draft: the subject and the email, both editable, with Preview and Send. It saves itself a
 * moment after typing stops. Preview and Send use what is on the screen, so what you read is what
 * goes out.
 */
export function OneOffDraft({ id, to, subject, body, path }: { id: string; to: string; subject: string; body: string; path: OneOffPath }) {
  const [text, setText] = useState<Text>({ subject, body, path })
  const [status, setStatus] = useState<'saved' | 'waiting' | 'saving' | 'failed' | 'restored'>('saved')
  const [problem, setProblem] = useState<string | null>(null)
  // The newest words, the words last confirmed saved, the site's own (tidied) copy of them, and whether a save is under way.
  const latest = useRef<Text>({ subject, body, path })
  const stored = useRef<Text>({ subject, body, path })
  const onSite = useRef<Text>({ subject, body, path })
  const saving = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  /** Send the newest words to the site, one save at a time, until the site has what is on the screen. */
  const save = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    if (saving.current) return
    saving.current = true
    try {
      while (!same(latest.current, stored.current)) {
        const sending = latest.current
        setStatus('saving')
        const res = await autosaveOneOffEmail(id, sending)
        if (!res.ok) {
          setProblem(res.error)
          setStatus('failed')
          reportProblem(`Draft not saved: ${res.error}`)
          return
        }
        stored.current = sending
        if (res.data) onSite.current = res.data
        if (same(latest.current, sending)) forgetLocally(id)
      }
      setProblem(null)
      setStatus('saved')
    } catch {
      // The request never reached the site. The words are still on this device.
      setProblem('No connection to the site.')
      setStatus('failed')
    } finally {
      saving.current = false
    }
  }, [id])

  const change = (next: Text) => {
    setText(next)
    latest.current = next
    keepLocally(id, next, onSite.current)
    setStatus('waiting')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(save, SAVE_AFTER_MS)
  }

  // On opening the page: bring back words that were typed here but never reached the site.
  useEffect(() => {
    const kept = keptLocally(id)
    if (kept && same(kept.base, onSite.current) && !same(kept.text, onSite.current)) {
      latest.current = kept.text
      void Promise.resolve().then(() => {
        setText(kept.text)
        setStatus('restored')
        void save()
      })
    } else if (kept) forgetLocally(id)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [id, save])

  // Leaving the page or switching apps: save now, without waiting for the pause.
  useEffect(() => {
    const now = () => {
      if (document.hidden) void save()
    }
    document.addEventListener('visibilitychange', now)
    return () => document.removeEventListener('visibilitychange', now)
  }, [save])

  const ready = text.subject.trim() !== '' && text.body.trim() !== ''
  return (
    <div className="space-y-3">
      <p className="text-sm">
        <span className="font-semibold">To:</span> {to} <span className="text-muted">(only)</span>
      </p>
      <Field label="Subject">
        <input value={text.subject} maxLength={MAX_ONE_OFF_SUBJECT} onChange={(e) => change({ ...text, subject: e.target.value })} onBlur={() => void save()} className={inputClass} />
      </Field>
      <Field label="Email" hint="Leave a blank line between paragraphs.">
        <textarea
          value={text.body}
          maxLength={MAX_ONE_OFF_BODY}
          rows={Math.min(24, Math.max(6, text.body.split('\n').length + Math.ceil(text.body.length / 160)))}
          onChange={(e) => change({ ...text, body: e.target.value })}
          onBlur={() => void save()}
          className={cn(inputClass, 'h-auto py-2 leading-relaxed')}
        />
      </Field>
      <Field label="Button under the email" hint="Their own one-tap sign-in link.">
        <select value={text.path} onChange={(e) => change({ ...text, path: e.target.value as OneOffPath })} className={cn(inputClass, 'w-auto')}>
          {(Object.keys(ONE_OFF_BUTTONS) as OneOffPath[]).map((p) => (
            <option key={p} value={p}>
              &ldquo;{ONE_OFF_BUTTONS[p]}&rdquo;: opens {PAGES[p]}
            </option>
          ))}
        </select>
      </Field>
      <p role="status" className={cn('text-xs', status === 'failed' ? 'font-semibold text-ember' : 'text-muted')}>
        {status === 'saved' && 'Draft saved. It saves by itself as you type. Not sent.'}
        {status === 'waiting' && 'Saving when you pause…'}
        {status === 'saving' && 'Saving…'}
        {status === 'restored' && 'Brought back what you typed here last time, which had not been saved. Saving it now…'}
        {status === 'failed' && (
          <>
            Not saved to the site yet: {problem} Your words are kept on this device and will be here when you come back.{' '}
            <button type="button" onClick={() => void save()} className="underline">
              Try again
            </button>
          </>
        )}
      </p>
      <div className="flex flex-wrap items-start gap-2">
        <EmailPreview load={() => showOneOffEmail(id, text)} disabled={!ready} />
        <ActionButton
          // A new button whenever the words change, so a half-confirmed send of older words cannot linger.
          key={`${text.subject}|${text.body.length}|${text.path}`}
          action={() => sendOneOffEmail(id, text)}
          onDone={() => forgetLocally(id)}
          requireCurrent
          size="sm"
          disabled={!ready}
          confirm={`Email ${to} "${text.subject.trim()}"?`}
        >
          Send to {to}
        </ActionButton>
        <ActionButton action={() => deleteOneOffEmail(id)} onDone={() => forgetLocally(id)} size="sm" variant="quiet" confirm="Delete this draft?">
          Delete
        </ActionButton>
      </div>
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
