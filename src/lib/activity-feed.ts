/** Helpers for showing a log newest first, split into days. Times are shown in Pacific. */
const PT = 'America/Los_Angeles'

/** The calendar day a moment falls on in the given time zone, as YYYY-MM-DD. */
export function dayKey(at: Date, timeZone = PT): string {
  return at.toLocaleDateString('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
}

/** "Today, Tuesday, December 8", "Yesterday, …", or the plain date; the year is added when it is not this year. */
export function dayLabel(key: string, todayKey: string): string {
  const date = new Date(`${key}T12:00:00Z`)
  const long = date.toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    ...(key.slice(0, 4) === todayKey.slice(0, 4) ? {} : { year: 'numeric' }),
  })
  const yesterday = new Date(`${todayKey}T12:00:00Z`)
  yesterday.setUTCDate(yesterday.getUTCDate() - 1)
  if (key === todayKey) return `Today, ${long}`
  if (key === yesterday.toISOString().slice(0, 10)) return `Yesterday, ${long}`
  return long
}

/** Split entries into days, keeping their order. Give it entries newest first to get the newest day first. */
export function groupByDay<T extends { at: Date }>(entries: T[], now = new Date(), timeZone = PT): { key: string; label: string; entries: T[] }[] {
  const today = dayKey(now, timeZone)
  const days: { key: string; label: string; entries: T[] }[] = []
  for (const entry of entries) {
    const key = dayKey(entry.at, timeZone)
    const last = days[days.length - 1]
    if (last?.key === key) last.entries.push(entry)
    else days.push({ key, label: dayLabel(key, today), entries: [entry] })
  }
  return days
}
