/** What the sign-in form shows after asking for a link. */
export type SignInOutcome = 'sent' | 'error'

type SendResult = { error?: { status?: number } | null }

/**
 * Ask for a sign-in link and always come back with an answer. `send` may reject (the
 * network dropped, or the page is open on an address that has since moved) or never
 * settle; both count as an error, so the form can never sit on "Sending…".
 *
 * A 400 or 404 is reported as sent: the form must not reveal who is on the roster.
 */
export async function requestSignInLink(send: () => Promise<SendResult>, timeoutMs = 20_000): Promise<SignInOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timedOut = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), timeoutMs)
  })
  try {
    const result = await Promise.race([send(), timedOut])
    if (result === 'timeout') return 'error'
    const status = result.error?.status
    return result.error && status !== 400 && status !== 404 ? 'error' : 'sent'
  } catch {
    return 'error'
  } finally {
    clearTimeout(timer)
  }
}
