export type BlackoutInput = { startDate: string; endDate: string; note: string | null }

const ISO = /\d{4}-\d{2}-\d{2}/g

/** Turn US dates (7/4/2027, 07-04-2027) into ISO (2027-07-04). */
function normalize(line: string): string {
  return line.replace(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g, (_, m, d, y) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`)
}

/**
 * Parse pasted or uploaded blackout dates, one range per line. A line with one
 * date is a single day; with two it's a range; any other text becomes the note.
 *   2027-07-04
 *   7/10/2027 - 7/12/2027, Ian's wedding
 *   start_date,end_date,note   (a CSV header line is ignored)
 */
export function parseBlackouts(text: string): BlackoutInput[] {
  const out: BlackoutInput[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = normalize(raw)
    const dates = line.match(ISO)
    if (!dates) continue
    const [a, b = a] = dates
    const note = line
      .replace(ISO, ' ')
      .replace(/^[\s,;:–-]*(?:to\b|through\b|thru\b)?[\s,;:–-]*/i, '')
      .replace(/^"|"$/g, '')
      .replace(/[\s,;:]+$/, '')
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
