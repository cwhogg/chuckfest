export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }

/** Postgres error code, wherever the driver or the query builder put it. */
function pgCode(err: unknown): string | undefined {
  for (let e = err as { code?: unknown; cause?: unknown } | undefined, depth = 0; e && depth < 4; e = e.cause as typeof e, depth++) {
    if (typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) return e.code
  }
  return undefined
}

/** What to show a person. Database errors are logged and replaced; our own messages pass through. */
export function friendlyError(err: unknown): string {
  const message = err instanceof Error ? err.message : ''
  const code = pgCode(err)
  if (code === '23505') return 'That already exists. Check for a duplicate, such as an email address or a year that is already in use.'
  if (code || /^Failed query/i.test(message)) {
    console.error('Database error in an action', err)
    return 'That could not be saved because of a problem on our side. Try again in a minute.'
  }
  return message || 'Something went wrong'
}

/** Run an action body and turn thrown errors into a message the UI can show. */
export async function attempt<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (err) {
    // redirect() and notFound() signal through errors; let them through.
    if (err && typeof err === 'object' && 'digest' in err && String((err as { digest: unknown }).digest).startsWith('NEXT_')) throw err
    return { ok: false, error: friendlyError(err) }
  }
}
