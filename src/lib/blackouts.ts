export type BlackoutInput = { startDate: string; endDate: string; note: string | null }

const ISO = /\d{4}-\d{2}-\d{2}/g

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\\.?'
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?'
const YEAR = '(?:,?\\s*(20\\d{2}))?'
const TO = '\\s*(?:-|–|—|to|through|thru)\\s*'
const pad = (n: string | number) => String(n).padStart(2, '0')

/**
 * Rewrite every date on a line as ISO (2027-07-04). Understands 7/4/2027, 07-04-2027,
 * 7/4, "July 4", "Jul 10-20" and "July 10 to July 20, 2027". A date written without a year
 * takes the year written elsewhere on the line, or else `defaultYear` (the trip's year).
 */
function normalize(line: string, defaultYear?: number): string {
  // Full numeric dates first, so their years are not mistaken for anything else.
  let out = line.replace(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g, (_, m, d, y) => `${y}-${pad(m)}-${pad(d)}`)
  const year = out.match(/\b(20\d{2})\b/)?.[1] ?? (defaultYear ? String(defaultYear) : null)
  if (!year) return out
  const month = (name: string) => pad(MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1)
  // "July 10-20" and "July 10-20, 2027": one month, two days.
  out = out.replace(new RegExp(`\\b${MONTH}\\s+${DAY}${TO}${DAY}(?![/\\d])${YEAR}`, 'gi'), (_, m, d1, d2, y) => `${y ?? year}-${month(m)}-${pad(d1)} ${y ?? year}-${month(m)}-${pad(d2)}`)
  // "July 10" and "July 10, 2027".
  out = out.replace(new RegExp(`\\b${MONTH}\\s+${DAY}(?!\\d)${YEAR}`, 'gi'), (_, m, d, y) => `${y ?? year}-${month(m)}-${pad(d)}`)
  // "7/10" with no year. Not "7-10": that reads as a range of days as easily as a date.
  out = out.replace(/(?<![\d/-])(\d{1,2})\/(\d{1,2})(?![\d/])/g, (whole, m, d) => (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31 ? `${year}-${pad(m)}-${pad(d)}` : whole))
  return out
}

/**
 * Parse pasted or uploaded blackout dates, one range per line. A line with one
 * date is a single day; with two it's a range; any other text becomes the note.
 *   2027-07-04
 *   7/10/2027 - 7/12/2027, Ian's wedding
 *   July 10-20 Mom's birthday        (no year: `defaultYear` is used)
 *   start_date,end_date,note         (a CSV header line is ignored)
 */
export function parseBlackouts(text: string, defaultYear?: number): BlackoutInput[] {
  const out: BlackoutInput[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = normalize(raw, defaultYear)
    const dates = line.match(ISO)
    if (!dates) continue
    const [a, b = a] = dates
    const note = line
      .replace(ISO, ' ')
      .replace(/^[\s,;:–—-]*(?:to\b|through\b|thru\b)?[\s,;:–—-]*/i, '')
      .replace(/^"|"$/g, '')
      .replace(/[\s,;:]+$/, '')
      .replace(/\s+/g, ' ')
      .trim()
    out.push({ startDate: a <= b ? a : b, endDate: a <= b ? b : a, note: note || null })
  }
  return out
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
/** Longest single blackout an admin can add from the calendar; longer is almost always a wrong year. */
export const MAX_BLACKOUT_DAYS = 92

function dayNumber(iso: string): number | null {
  if (!ISO_DAY.test(iso)) return null
  const [y, m, d] = iso.split('-').map(Number)
  const t = Date.UTC(y, m - 1, d)
  const back = new Date(t)
  // Reject dates that do not exist (2027-02-30 would otherwise roll over into March).
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return null
  return t / 86_400_000
}

/** How many days a range covers, counting both ends. */
export function daysInRange(startDate: string, endDate: string): number {
  return (dayNumber(endDate) ?? 0) - (dayNumber(startDate) ?? 0) + 1
}

/**
 * Check one blackout picked on the calendar. A missing stop date means a single day, and a
 * stop date before the start date is swapped. Throws a message an admin can act on.
 */
export function checkBlackout(input: { startDate: string; endDate?: string | null; note?: string | null }): BlackoutInput {
  const a = input.startDate.trim()
  const b = (input.endDate ?? '').trim() || a
  if (!a) throw new Error('Pick a start date on the calendar.')
  if (dayNumber(a) == null) throw new Error('The start date is not a real date.')
  if (dayNumber(b) == null) throw new Error('The stop date is not a real date.')
  const [startDate, endDate] = a <= b ? [a, b] : [b, a]
  if (daysInRange(startDate, endDate) > MAX_BLACKOUT_DAYS) {
    throw new Error('That is more than three months. Check the year on the stop date, or add it as shorter ranges.')
  }
  const note = (input.note ?? '').trim().slice(0, 120)
  return { startDate, endDate, note: note || null }
}

type Dated = { startDate: string; endDate: string; yearly?: boolean }

const realDay = (y: number, monthDay: string) => {
  const iso = `${y}-${monthDay}`
  // February 29 in a year without one falls back to February 28.
  return dayNumber(iso) == null ? `${y}-02-28` : iso
}

/**
 * The dates to avoid as they fall in one year. A yearly date (a birthday) is moved to that
 * year; a one-off date is returned only if it touches that year.
 */
export function inYear<T extends Dated>(rows: T[], year: number): T[] {
  const out: T[] = []
  for (const row of rows) {
    if (!row.yearly) {
      if (Number(row.startDate.slice(0, 4)) <= year && year <= Number(row.endDate.slice(0, 4))) out.push(row)
      continue
    }
    const span = Number(row.endDate.slice(0, 4)) - Number(row.startDate.slice(0, 4))
    out.push({ ...row, startDate: realDay(year, row.startDate.slice(5)), endDate: realDay(year + span, row.endDate.slice(5)) })
  }
  return out.sort((a, b) => a.startDate.localeCompare(b.startDate))
}
