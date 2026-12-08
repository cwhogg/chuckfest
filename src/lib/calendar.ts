/** Month helpers for calendar grids. Dates are YYYY-MM-DD strings; months are YYYY-MM. */

const pad = (n: number) => String(n).padStart(2, '0')

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const
export const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

/** "2027-07-04" → "2027-07" */
export const monthOf = (isoDate: string) => isoDate.slice(0, 7)

/** Move a YYYY-MM month forward or back. */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`
}

/** "July 2027" */
export function monthTitle(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return `${MONTH_NAMES[m - 1]} ${y}`
}

/** "Sunday, July 4, 2027" */
export function longDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  return `${WEEKDAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${MONTH_NAMES[m - 1]} ${d}, ${y}`
}

/**
 * The weeks of a month, Sunday first. Each week has seven slots; days outside the
 * month are null, so every row lines up under the weekday headings.
 */
export function monthWeeks(month: string): (string | null)[][] {
  const [y, m] = month.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const cells: (string | null)[] = Array.from({ length: first }, () => null)
  for (let d = 1; d <= days; d++) cells.push(`${month}-${pad(d)}`)
  while (cells.length % 7) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7))
}

/** Move a date by whole days. */
export function shiftDay(isoDate: string, by: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + by))
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}

/**
 * What a click on `day` does to a start/stop selection: the first click sets the start,
 * the second sets the stop (whichever order they were clicked in), and a third starts over.
 */
export function pickDay(sel: { start: string; end: string }, day: string): { start: string; end: string } {
  if (!sel.start || sel.end) return { start: day, end: '' }
  return day < sel.start ? { start: day, end: sel.start } : { start: sel.start, end: day }
}
