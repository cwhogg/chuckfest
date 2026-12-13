/** The code in a sign-in email, for signing in where the email's button cannot reach. */
export const SIGN_IN_CODE_DIGITS = 6

/** Minutes a code is good for: the same as the link it is sent with. */
export const SIGN_IN_CODE_MINUTES = 30

/** Wrong guesses allowed before a code stops working. */
export const SIGN_IN_CODE_TRIES = 5

/** The digits of what was typed, or null when it is not a whole code. Spaces and dashes are fine. */
export function cleanSignInCode(typed: string): string | null {
  const digits = typed.replace(/[\s-]/g, '')
  return new RegExp(`^\\d{${SIGN_IN_CODE_DIGITS}}$`).test(digits) ? digits : null
}

/**
 * Is the page open from the icon on a phone's Home Screen? There the button in an email is no
 * use: a phone opens email links in its browser, which does not share the app's sign-in.
 */
export function openedFromHomeScreen(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(display-mode: standalone)').matches === true || (navigator as { standalone?: boolean }).standalone === true
}
