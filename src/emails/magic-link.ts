import { emailLayout } from './layout'

/**
 * The sign-in email. The code is for the Chuckfest app on a phone's Home Screen: a phone opens
 * the button in its browser, which is signed in separately from the app.
 */
export function magicLinkEmail(url: string, code: string) {
  return {
    subject: `Your Chuckfest sign-in link (code ${code})`,
    html: emailLayout({
      heading: 'Sign in to Chuckfest',
      body: '<p>Tap the button to sign in. The link works once and expires in 30 minutes.</p>',
      cta: { label: 'Sign in', url },
      after: `<p style="margin:0 0 8px">Signing in to the Chuckfest app on your Home Screen? The button opens your browser instead, so type this code in the app:</p>
<p style="margin:0;font-size:30px;font-weight:700;letter-spacing:.16em;color:#3d352e">${code}</p>`,
    }),
    text: `Sign in to Chuckfest: ${url}\n\nThe link works once and expires in 30 minutes.\n\nSigning in to the Chuckfest app on your Home Screen? Type this code in the app instead: ${code}`,
  }
}
