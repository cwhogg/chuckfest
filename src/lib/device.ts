/** A short, human name for the device behind a browser's user-agent string. */
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? ''
  if (!ua) return 'Unknown device'
  // Scripted checks of the site, not a person at a screen.
  if (/HeadlessChrome|^curl\/|^node|undici|puppeteer/i.test(ua)) return 'Automated check'
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua)) return 'iPad'
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet'
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac'
  if (/Windows/.test(ua)) return 'Windows PC'
  if (/Linux|CrOS/.test(ua)) return 'Computer'
  return 'Other device'
}

export const AUTOMATED = 'Automated check'
