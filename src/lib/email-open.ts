/**
 * Knowing that an email was opened. Each tracked email carries a one-pixel image whose address
 * names that email's row in the send log; a mail app loads the image when it shows the message,
 * and that load is recorded once (see src/server/email-opens.ts).
 *
 * What it can and cannot tell: a mail app that does not load images (many do until asked)
 * records nothing even though the email was read, and Apple Mail's privacy protection loads
 * images for every email whether or not it is ever read. A recorded open is a good hint, not proof.
 */

/**
 * An image loaded this soon after sending was fetched by the mail service as the email arrived
 * (Apple Mail's privacy protection and some scanners do this), not by a person reading it.
 */
export const ON_ARRIVAL_SECONDS = 90

export const loadedOnArrival = (secondsAfterSend: unknown) => typeof secondsAfterSend === 'number' && secondsAfterSend < ON_ARRIVAL_SECONDS

export const openPixelPath = (notificationId: string) => `/api/email-open/${notificationId}`

/** Add the open-tracking image to an email's HTML, just before the end of its body. */
export function withOpenPixel(html: string, pixelUrl: string): string {
  const img = `<img src="${pixelUrl}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">`
  return html.includes('</body>') ? html.replace('</body>', `${img}</body>`) : html + img
}

/** A transparent 1×1 GIF. */
export const PIXEL = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), (c) => c.charCodeAt(0))
