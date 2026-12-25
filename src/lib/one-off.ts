/** A one-off email: written by an admin for one member, kept as a draft until it is sent. */
export type OneOffEmail = {
  id: string
  memberId: string
  subject: string
  /** Plain text. A blank line starts a new paragraph. */
  body: string
  /** The page the email's button opens, signed in. */
  path: OneOffPath
  /** When it was sent, as an ISO time; absent while it is a draft. */
  sentAt?: string
}

/** Where the button in a one-off email can lead, and what the button says. */
export const ONE_OFF_BUTTONS = {
  '/dates': 'Open my dates',
  '/sites': 'Open the sites',
  '/': 'Open Chuckfest',
} as const
export type OneOffPath = keyof typeof ONE_OFF_BUTTONS

export const MAX_ONE_OFF_SUBJECT = 150
export const MAX_ONE_OFF_BODY = 5000

/** The paragraphs of a body: split on blank lines, with stray space trimmed and empty ones dropped. */
export function paragraphsOf(body: string): string[] {
  return body
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
}

/** The subject and body as they will be stored and sent, or an error saying what is wrong with them. */
export function cleanOneOff(input: { subject: string; body: string; path: string }): { subject: string; body: string; path: OneOffPath } {
  const subject = input.subject.replace(/\s+/g, ' ').trim()
  const body = paragraphsOf(input.body).join('\n\n')
  if (!subject) throw new Error('Write a subject first.')
  if (!body) throw new Error('Write the email first.')
  if (subject.length > MAX_ONE_OFF_SUBJECT) throw new Error(`The subject is too long: keep it under ${MAX_ONE_OFF_SUBJECT} characters.`)
  if (body.length > MAX_ONE_OFF_BODY) throw new Error(`The email is too long: keep it under ${MAX_ONE_OFF_BODY} characters.`)
  const path = (input.path in ONE_OFF_BUTTONS ? input.path : '/dates') as OneOffPath
  return { subject, body, path }
}
