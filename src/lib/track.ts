/**
 * Visit tracking, in the browser: which pages a signed-in member looks at, which buttons and
 * links they press, and anything that goes wrong for them. It exists so an admin can see where
 * someone got to and whether something blocked them (Admin, then Activity).
 *
 * What is recorded: the page's path, the words on what was pressed, and the text of an error or
 * a "not saved" message. Never what someone typed into a field.
 */

export type TrackedEvent = { kind: 'view' | 'click' | 'problem' | 'error'; path: string; label?: string }

export const MAX_LABEL = 140
export const MAX_BATCH = 25

const queue: (TrackedEvent & { at: number })[] = []
let timer: ReturnType<typeof setTimeout> | null = null
let lastView = { path: '', at: 0 }

const clean = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL)

export function track(kind: TrackedEvent['kind'], label?: string, path?: string) {
  if (typeof window === 'undefined') return
  const where = path ?? window.location.pathname
  const now = Date.now()
  if (kind === 'view') {
    // The same page reported twice in a moment is one view.
    if (lastView.path === where && now - lastView.at < 2000) return
    lastView = { path: where, at: now }
  }
  queue.push({ kind, path: where, at: now, ...(label ? { label: clean(label) } : {}) })
  if (queue.length >= MAX_BATCH) return flush()
  timer ??= setTimeout(flush, 1500)
}

/**
 * Browser notices that arrive as errors but mean nothing went wrong. "ResizeObserver loop…" is
 * the browser saying a map or panel was still settling its size when it drew the screen; it
 * finishes on the next frame. Recording it made a working page look broken in Activity.
 */
export const harmlessNotice = (message: string) => /^ResizeObserver loop (completed with undelivered notifications|limit exceeded)/i.test(message.trim())

/** A message the page showed because something did not work: "Not saved", "Admins only", and so on. */
export const reportProblem = (message: string) => track('problem', message)

/** Send what has been collected. Uses a beacon so it still goes out as the page is being left. */
export function flush() {
  if (timer) clearTimeout(timer)
  timer = null
  if (!queue.length || typeof navigator === 'undefined') return
  // Each event says how long ago it happened, so the order within a batch is kept when stored.
  const now = Date.now()
  const body = JSON.stringify({ events: queue.splice(0, MAX_BATCH).map(({ at, ...event }) => ({ ...event, ago: now - at })) })
  try {
    if (!navigator.sendBeacon?.('/api/track', new Blob([body], { type: 'application/json' }))) {
      void fetch('/api/track', { method: 'POST', body, headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(() => {})
    }
  } catch {
    // Tracking must never get in the way of the page.
  }
}

/** The words on whatever was pressed: its label for screen readers, or its text. Never a field's value. */
export function labelOf(el: Element): string {
  const named = el.getAttribute('aria-label') ?? ''
  if (named) return clean(named)
  if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) {
    const label = el.closest('label')?.textContent ?? el.getAttribute('name') ?? el.getAttribute('type') ?? 'field'
    const state = el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio') ? (el.checked ? ' (on)' : ' (off)') : ''
    return clean(label) + state
  }
  return clean(el.textContent ?? '') || el.tagName.toLowerCase()
}

/** What counts as a press worth recording. */
export const PRESSABLE = 'a, button, summary, [role="radio"], [role="button"], input[type="checkbox"], input[type="radio"], select'
